import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, LoaderCircle } from 'lucide-react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Alert } from './ui';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export default function PdfViewer({ url }) {
  const [doc, setDoc] = useState(null),
    [page, setPage] = useState(1),
    [zoom, setZoom] = useState(1),
    [width, setWidth] = useState(450),
    [busy, setBusy] = useState(true),
    [error, setError] = useState('');
  const container = useRef(null),
    canvas = useRef(null),
    render = useRef(null);
  useEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver((entries) =>
      setWidth(Math.max(250, entries[0].contentRect.width - 24)),
    );
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let alive = true;
    setError('');
    setBusy(true);
    setPage(1);
    const task = pdfjs.getDocument({ url, withCredentials: true, isEvalSupported: false });
    task.promise
      .then((result) => {
        if (alive) setDoc(result);
      })
      .catch(() => {
        if (alive) {
          setError('Không hiển thị được PDF. Bạn có thể mở tài liệu gốc ở tab riêng.');
          setBusy(false);
        }
      });
    return () => {
      alive = false;
      render.current?.cancel();
      void task.destroy();
    };
  }, [url]);
  useEffect(() => {
    if (!doc || !canvas.current) return;
    let cancelled = false;
    setBusy(true);
    setError('');
    let task;
    async function paint() {
      try {
        const p = await doc.getPage(page);
        if (cancelled) return;
        const natural = p.getViewport({ scale: 1 }),
          viewport = p.getViewport({ scale: (width / natural.width) * zoom });
        const element = canvas.current,
          ratio = Math.min(window.devicePixelRatio || 1, 2);
        element.width = Math.ceil(viewport.width * ratio);
        element.height = Math.ceil(viewport.height * ratio);
        element.style.width = viewport.width + 'px';
        element.style.height = viewport.height + 'px';
        task = p.render({
          canvasContext: element.getContext('2d'),
          viewport,
          transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0],
        });
        render.current = task;
        await task.promise;
        if (!cancelled) setBusy(false);
      } catch (e) {
        if (!cancelled && e.name !== 'RenderingCancelledException') {
          setError('Chưa dựng được trang PDF này. Thử đổi trang hoặc mở tài liệu riêng.');
          setBusy(false);
        }
      }
    }
    void paint();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, page, zoom, width]);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-500">
        <div className="flex items-center gap-2">
          <button
            className="rounded p-1 hover:bg-slate-100"
            aria-label="Trang PDF trước"
            disabled={!doc || page <= 1}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <span>
            Trang {page} / {doc?.numPages || '…'}
          </span>
          <button
            className="rounded p-1 hover:bg-slate-100"
            aria-label="Trang PDF sau"
            disabled={!doc || page >= doc.numPages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            aria-label="Thu nhỏ PDF"
            disabled={zoom <= 0.6}
            onClick={() => setZoom(Math.max(0.6, zoom - 0.2))}
            className="p-1"
          >
            <ZoomOut size={15} />
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button
            aria-label="Phóng to PDF"
            disabled={zoom >= 1.8}
            onClick={() => setZoom(Math.min(1.8, zoom + 0.2))}
            className="p-1"
          >
            <ZoomIn size={15} />
          </button>
        </div>
      </div>
      <div ref={container} className="relative h-[800px] overflow-auto bg-[#e8ebe6] p-3">
        {busy && (
          <div className="sticky left-0 top-0 z-10 mb-3 flex items-center gap-2 rounded-lg bg-white/95 p-3 text-xs text-slate-500">
            <LoaderCircle size={14} className="animate-spin" />
            Đang hiển thị tài liệu…
          </div>
        )}
        {error && <Alert>{error}</Alert>}
        <canvas
          ref={canvas}
          aria-label={'Trang ' + page + ' của tài liệu PDF gốc'}
          className="mx-auto bg-white shadow-sm"
        />
      </div>
    </div>
  );
}
