/* Camera scanner. BarcodeDetector where the browser has it, otherwise ZXing, loaded only when needed. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../components/bits';

interface Detector { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> }
type DetectorClass = { new (o: { formats: string[] }): Detector; getSupportedFormats?(): Promise<string[]> };

export default function Scanner({ title, onText, onClose }: { title: string; onText: (t: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    let controls: { stop(): void } | null = null;
    const found = (t: string) => { if (!stop) { stop = true; onText(t); } };
    void (async () => {
      const el = video.current!;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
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
          controls = await new BrowserQRCodeReader().decodeFromVideoElement(el, (r) => { if (r) found(r.getText()); });
        }
      } catch (e) {
        if (!stop) setError((e as DOMException).name === 'NotAllowedError' ? 'The camera is blocked for this site. You can type it in instead.' : 'No camera is available. You can type it in instead.');
      }
    })();
    return () => { stop = true; clearTimeout(timer); controls?.stop(); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <div class="scanner" role="dialog" aria-modal="true" aria-label={title}>
      <video ref={video} muted playsInline />
      <div class="bar2"><span class="t-body-s" role="status">{error || title}</span><Button kind="secondary" size="field" onClick={onClose}>Close</Button></div>
    </div>
  );
}
