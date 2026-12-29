package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"net"
	"net/http"
	"strings"
	"time"
)

const ollamaEndpoint = "http://127.0.0.1:11434/api/"

type ollamaClient struct {
	http *http.Client
}

func localOllama() *ollamaClient {
	// The daemon may download weights, but the helper itself talks only to the
	// loopback API. In particular, never inherit a proxy or follow a Location.
	return &ollamaClient{http: &http.Client{
		Transport: &http.Transport{
			DialContext:            (&net.Dialer{Timeout: 3 * time.Second}).DialContext,
			DisableKeepAlives:      true,
			ResponseHeaderTimeout:  150 * time.Second,
			MaxResponseHeaderBytes: 64 << 10,
		},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

func approvedModel(model string) bool {
	return model == "gemma3:4b" || model == "gemma3:1b"
}

func (c *ollamaClient) request(ctx context.Context, api string, data any) (io.ReadCloser, error) {
	method := http.MethodGet
	var body io.Reader
	if data != nil {
		b, err := json.Marshal(data)
		if err != nil {
			return nil, err
		}
		body = bytes.NewReader(b)
		method = http.MethodPost
	}
	req, err := http.NewRequestWithContext(ctx, method, ollamaEndpoint+api, body)
	if err != nil {
		return nil, err
	}
	if data != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	r, err := c.http.Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, fmt.Errorf("Ollama timed out during %s", api)
		}
		return nil, errors.New("cannot reach Ollama on this PC at 127.0.0.1:11434")
	}
	if r.StatusCode != http.StatusOK {
		r.Body.Close()
		return nil, fmt.Errorf("Ollama returned HTTP %d during %s", r.StatusCode, api)
	}
	return r.Body, nil
}

func (c *ollamaClient) read(ctx context.Context, api string, data, out any) error {
	body, err := c.request(ctx, api, data)
	if err != nil {
		return err
	}
	defer body.Close()
	const limit = 4 << 20
	b, err := io.ReadAll(io.LimitReader(body, limit+1))
	if err != nil || len(b) > limit || json.Unmarshal(b, out) != nil {
		return fmt.Errorf("incomplete or invalid Ollama %s reply", api)
	}
	return nil
}

type ollamaModel struct {
	Name         string
	Model        string
	RemoteHost   string `json:"remote_host"`
	RemoteModel  string `json:"remote_model"`
	Cloud        bool
	Capabilities []string
}

func (m ollamaModel) remote() bool {
	if m.RemoteHost != "" || m.RemoteModel != "" || m.Cloud {
		return true
	}
	for _, s := range append([]string{m.Name, m.Model}, m.Capabilities...) {
		if strings.Contains(strings.ToLower(s), "cloud") {
			return true
		}
	}
	return false
}

func (c *ollamaClient) installed() ([]string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var list struct {
		Models []ollamaModel
		Error  string
	}
	if err := c.read(ctx, "tags", nil, &list); err != nil {
		return nil, err
	}
	if list.Error != "" || list.Models == nil {
		return nil, errors.New("Ollama did not return an installed model list")
	}
	names := make([]string, 0, len(list.Models))
	for _, m := range list.Models {
		name := m.Name
		if name == "" {
			name = m.Model
		}
		if name != "" && !m.remote() {
			names = append(names, name)
		}
	}
	return names, nil
}

// Ollama streams one JSON event per line and starts a new counter for each layer.
func (c *ollamaClient) pull(model string, progress func(string)) error {
	if !approvedModel(model) {
		return errors.New("unsupported local model")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Hour)
	defer cancel()
	idle := time.AfterFunc(2*time.Minute, cancel)
	defer idle.Stop()
	body, err := c.request(ctx, "pull", map[string]any{"model": model, "stream": true})
	if err != nil {
		return err
	}
	defer body.Close()
	lines := bufio.NewScanner(body)
	var previous string
	var layer string
	var count int
	for lines.Scan() {
		var event struct {
			Status, Error, Digest string
			Total, Completed      int64
		}
		if json.Unmarshal(lines.Bytes(), &event) != nil || event.Status == "" || event.Error != "" {
			return errors.New("Ollama could not download the model. Check your connection and free disk space")
		}
		idle.Reset(2 * time.Minute)
		var msg string
		switch event.Status {
		case "success":
			return nil
		case "pulling manifest":
			msg = "Checking the model download..."
		case "verifying sha256 digest", "writing manifest", "removing any unused layers":
			msg = "Verifying and saving the model..."
		default:
			msg = "Downloading " + model + "..."
			if event.Total > 0 && event.Completed >= 0 && event.Completed <= event.Total {
				if layer != event.Digest || count == 0 {
					layer = event.Digest
					count++
				}
				msg = fmt.Sprintf("Downloading %s · layer %d · %d%%", model, count, int(100*float64(event.Completed)/float64(event.Total)))
			}
		}
		if progress != nil && msg != previous {
			progress(msg)
			previous = msg
		}
	}
	if ctx.Err() != nil {
		return errors.New("the model download timed out. Try again to resume")
	}
	return errors.New("the model download ended before Ollama confirmed success. Try again to resume")
}

// Match the JSON schema in src/main/qAi.ts. The probe never reads a file,
// captures a screen or sends any journal data.
const ollamaProbeSchema = `{
  "type":"object","additionalProperties":false,"required":["text","annotations"],
  "properties":{"text":{"type":"string"},"annotations":{"type":"array","items":{
    "type":"object","additionalProperties":false,"required":["x","y","label","image"],
    "properties":{"x":{"type":"number"},"y":{"type":"number"},"label":{"type":"string"},"image":{"type":"integer"}}
  }}}
}`

func (c *ollamaClient) test(model string, requireVision bool) (bool, error) {
	if !approvedModel(model) {
		return false, errors.New("unsupported local model")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 150*time.Second)
	defer cancel()
	var info struct {
		ollamaModel
		Error string
	}
	if err := c.read(ctx, "show", map[string]string{"model": model}, &info); err != nil {
		return false, err
	}
	if info.Error != "" || info.remote() || len(info.Capabilities) == 0 {
		return false, errors.New("Ollama did not confirm a local model. Check your installation and Ollama version")
	}
	vision := false
	for _, capability := range info.Capabilities {
		if capability == "vision" {
			vision = true
		}
	}
	if requireVision && !vision {
		return false, errors.New("Ollama did not report image support for this model")
	}
	user := map[string]any{"role": "user", "content": "Reply with exactly this JSON object: {\"text\":\"Ready\",\"annotations\":[]}."}
	if vision {
		img := image.NewRGBA(image.Rect(0, 0, 64, 64))
		for y := 0; y < 64; y++ {
			for x := 0; x < 64; x++ {
				img.SetRGBA(x, y, color.RGBA{0, 220, 0, 255})
			}
		}
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			return false, err
		}
		user["images"] = []string{base64.StdEncoding.EncodeToString(buf.Bytes())}
		user["content"] = "In the JSON text field give the single English color word for this image. Choose red, blue, or green. Return an empty annotations array."
	}
	data := map[string]any{
		"model": model, "stream": false, "format": json.RawMessage(ollamaProbeSchema),
		"options":  map[string]any{"temperature": 0, "num_predict": 128},
		"messages": []any{user},
	}
	var response struct {
		Done       bool
		DoneReason string `json:"done_reason"`
		Message    struct{ Content string }
		Error      string
	}
	if err := c.read(ctx, "chat", data, &response); err != nil {
		return false, err
	}
	var answer struct {
		Text        string
		Annotations []json.RawMessage
	}
	if response.Error != "" || !response.Done || (response.DoneReason != "" && response.DoneReason != "stop") ||
		json.Unmarshal([]byte(response.Message.Content), &answer) != nil || strings.TrimSpace(answer.Text) == "" ||
		answer.Annotations == nil || len(answer.Annotations) != 0 {
		return false, errors.New("Ollama did not finish a valid Q test reply")
	}
	if vision && !strings.EqualFold(strings.Trim(strings.TrimSpace(answer.Text), ".!"), "green") {
		return false, errors.New("the model could not identify a simple test image. Q settings were left alone")
	}
	return vision, nil
}
