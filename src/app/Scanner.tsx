/* Camera scanner. BarcodeDetector where the browser has it, otherwise ZXing, loaded only when needed. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../components/bits';

interface Detector { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> }
type DetectorClass = { new (o: { formats: string[] }): Detector; getSupportedFormats?(): Promise<string[]> };

const TRY_HARDER = 3; // DecodeHintType.TRY_HARDER
/* ZXing misses about a third of dense codes at any one size and angle, most of all a perfectly straight one.
   Each frame is therefore read at another scale and tilt. */
const VIEWS: [scale: number, tilt: number][] = [[1, 0], [0.8, 3], [0.62, -4], [1, 6], [0.8, -8], [0.5, 0], [0.62, 11]];

export default function Scanner({ title, onText, onClose }: { title: string; onText: (t: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    const found = (t: string) => { if (!stop) { stop = true; onText(t); } };
    void (async () => {
      const el = video.current!;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (stop) return stream.getTracks().forEach((t) => t.stop());
        el.srcObject = stream;
        await el.play();
        const BD = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
        const formats = BD?.getSupportedFormats ? await BD.getSupportedFormats() : [];
        if (BD && formats.includes('qr_code')) {
          const det = new BD({ formats: ['qr_code'] });
          const tick = async () => {
            if (stop) return;
            try { const r = await det.detect(el); if (r[0]) return found(r[0].rawValue); } catch { /* next frame */ }
            timer = window.setTimeout(() => void tick(), 180);
          };
          void tick();
        } else {
          const { BrowserQRCodeReader } = await import('@zxing/browser');
          if (stop) return;
          const reader = new BrowserQRCodeReader(new Map([[TRY_HARDER, true]]) as never);
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
          let n = 0;
          const tick = () => {
            if (stop) return;
            const [scale, tilt] = VIEWS[n++ % VIEWS.length]!;
            const k = scale * Math.min(1, 1280 / Math.max(el.videoWidth, el.videoHeight, 1));
            const w = (canvas.width = Math.round(el.videoWidth * k)), h = (canvas.height = Math.round(el.videoHeight * k));
            if (w && h) {
              ctx.fillStyle = '#fff';
              ctx.fillRect(0, 0, w, h);
              ctx.translate(w / 2, h / 2);
              ctx.rotate((tilt * Math.PI) / 180);
              ctx.drawImage(el, -w / 2, -h / 2, w, h);
              try { return found(reader.decodeFromCanvas(canvas).getText()); } catch { /* next view */ }
            }
            timer = window.setTimeout(tick, 90);
          };
          tick();
        }
      } catch (e) {
        if (!stop) setError((e as DOMException).name === 'NotAllowedError' ? 'The camera is blocked for this site. You can type it in instead.' : 'No camera is available. You can type it in instead.');
      }
    })();
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <div class="scanner" role="dialog" aria-modal="true" aria-label={title}>
      <video ref={video} muted playsInline />
      <div class="bar2"><span class="t-body-s" role="status">{error || title}</span><Button kind="secondary" size="field" onClick={onClose}>Close</Button></div>
    </div>
  );
}
