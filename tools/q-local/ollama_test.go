package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image/png"
	"net"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

func mockOllama(t *testing.T, handler http.HandlerFunc) *ollamaClient {
	t.Helper()
	s := httptest.NewServer(handler)
	t.Cleanup(s.Close)
	c := localOllama()
	tr := c.http.Transport.(*http.Transport)
	if tr.Proxy != nil {
		t.Fatal("must bypass proxy")
	}
	tr.DialContext = func(ctx context.Context, network, addr string) (net.Conn, error) {
		if addr != "127.0.0.1:11434" {
			t.Errorf("unexpected address %q", addr)
		}
		return (&net.Dialer{}).DialContext(ctx, network, s.Listener.Addr().String())
	}
	return c
}

func TestOllamaInventory(t *testing.T) {
	c := mockOllama(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/tags" || r.Method != "GET" {
			t.Errorf("unexpected request %s %s", r.Method, r.URL)
		}
		fmt.Fprint(w, `{"models":[{"name":"local"},{"name":"gemma3:4b"},{"name":"gemma3:1b","remote_host":"cloud"},{"name":"q:cloud"}]}`)
	})
	names, err := c.installed()
	if err != nil || !slices.Equal(names, []string{"local", "gemma3:4b"}) {
		t.Fatalf("%v, %v", names, err)
	}
}

func TestOllamaRejectsRedirectsAndUnknownModels(t *testing.T) {
	c := mockOllama(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/tags" {
			t.Errorf("unexpected request %s", r.URL)
		}
		http.Redirect(w, r, "/unexpected", 307)
	})
	if _, err := c.installed(); err == nil {
		t.Fatal("accepted redirect")
	}
	for _, m := range []string{"gemma3:4b-cloud", "gemma3", "gemma3:4b ", "gemma3:2b", ""} {
		if err := c.pull(m, nil); err == nil {
			t.Fatal("pulled unapproved model")
		}
		if _, err := c.test(m, false); err == nil {
			t.Fatal("tested unapproved model")
		}
	}
}

func TestOllamaPull(t *testing.T) {
	for _, last := range []string{`{"status":"success"}`, `{"error":"disk full"}`, "", "broken"} {
		c := mockOllama(t, func(w http.ResponseWriter, r *http.Request) {
			var req struct {
				Model  string
				Stream bool
			}
			if r.URL.Path != "/api/pull" || r.Method != "POST" || json.NewDecoder(r.Body).Decode(&req) != nil || req.Model != "gemma3:4b" || !req.Stream {
				t.Error("invalid pull")
			}
			for range 2 {
				fmt.Fprintln(w, `{"status":"pulling abc","digest":"abc","total":100,"completed":50}`)
				w.(http.Flusher).Flush()
			}
			fmt.Fprint(w, last)
		})
		var events []string
		err := c.pull("gemma3:4b", func(s string) { events = append(events, s) })
		if (err == nil) != strings.Contains(last, "success") || len(events) != 1 || !strings.Contains(events[0], "50%") {
			t.Errorf("%q: %v, %v", last, events, err)
		}
	}
}

func TestOllamaBlocksBeforeChat(t *testing.T) {
	for _, info := range []string{`{"capabilities":["completion"]}`, `{"capabilities":["vision"],"remote_host":"example.com"}`, `{"capabilities":["vision"],"remote_model":"q"}`, `{"capabilities":["vision"],"cloud":true}`, `{"capabilities":["cloud","vision"]}`, `{"capabilities":["vision"],"name":"q:cloud"}`, `{}`} {
		c := mockOllama(t, func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/api/show" {
				t.Errorf("unexpected request %s", r.URL)
			}
			fmt.Fprint(w, info)
		})
		if _, err := c.test("gemma3:4b", true); err == nil {
			t.Errorf("accepted %s", info)
		}
	}
}

func TestOllamaProbe(t *testing.T) {
	const valid = `{"text":"green","annotations":[]}`
	for _, test := range []struct {
		vision   bool
		reply    string
		done, ok bool
	}{
		{true, valid, true, true}, {true, `{"text":"Blue","annotations":[]}`, true, false}, {false, valid, true, true}, {false, valid, false, false},
		{true, `{"text":"green"}`, true, false}, {false, `{"text":" ","annotations":[]}`, true, false},
		{true, `{"text":"green","annotations":null}`, true, false}, {false, valid + "...", true, false},
	} {
		model := "gemma3:1b"
		if test.vision {
			model = "gemma3:4b"
		}
		c := mockOllama(t, func(w http.ResponseWriter, r *http.Request) {
			var req struct {
				Model    string
				Messages []struct {
					Role   string
					Images []string
				}
				Format        struct{ Required []string }
				Stream, Think *bool
			}
			if r.Method != "POST" || json.NewDecoder(r.Body).Decode(&req) != nil || req.Model != model {
				t.Error("invalid probe")
			}
			switch r.URL.Path {
			case "/api/show":
				if test.vision {
					fmt.Fprint(w, `{"capabilities":["completion","vision"]}`)
				} else {
					fmt.Fprint(w, `{"capabilities":["completion"]}`)
				}
			case "/api/chat":
				if req.Stream == nil || *req.Stream || req.Think != nil || !slices.Equal(req.Format.Required, []string{"text", "annotations"}) || len(req.Messages) != 1 {
					t.Error("invalid chat request")
					return
				}
				images := req.Messages[0].Images
				if test.vision {
					if len(images) != 1 {
						t.Error("missing image")
						return
					}
					img, err := png.Decode(base64.NewDecoder(base64.StdEncoding, strings.NewReader(images[0])))
					if err != nil || img.Bounds().Dx() != 64 {
						t.Error("expected synthetic PNG")
					}
				} else if len(images) != 0 {
					t.Error("sent images to text model")
				}
				json.NewEncoder(w).Encode(map[string]any{"done": test.done, "message": map[string]string{"content": test.reply}})
			default:
				t.Errorf("unexpected request %s", r.URL)
			}
		})
		vision, err := c.test(model, test.vision)
		if (err == nil) != test.ok || test.ok && vision != test.vision {
			t.Errorf("%v: vision %v, err %v", test, vision, err)
		}
	}
}
