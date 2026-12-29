/** What stands in place of a picture whose file is not here: it is lost, or still on its way from his other computer. */
import { useStore } from '../state/store'

export function PictureMissing({ lost = 'Image file missing' }: { lost?: string }) {
  const isComing = useStore((s) => (s.sync?.pictures ?? 0) > 0)
  return <>{isComing ? 'This picture is still on its way' : lost}</>
}
