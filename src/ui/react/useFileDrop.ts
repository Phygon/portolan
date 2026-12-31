import { useEffect, useRef, useState } from 'react';

/** Fensterweites Datei-Drag-and-drop; liefert, ob gerade Dateien gezogen werden. */
export function useFileDrop(
  onFile: (file: File) => void,
  disabled: boolean,
): boolean {
  const dragDepthRef = useRef(0);
  const [dragging, setDragging] = useState(false);

  // Die globale Drag-Behandlung gehört in die React-Karte.
  useEffect(() => {
    const hasFiles = (event: DragEvent) =>
      event.dataTransfer?.types.includes('Files') ?? false;
    const endDrag = () => {
      dragDepthRef.current = 0;
      setDragging(false);
    };
    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setDragging(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = () => {
      if (dragDepthRef.current === 0) return;
      dragDepthRef.current -= 1;
      if (dragDepthRef.current === 0) endDrag();
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      endDrag();
      if (disabled) return;
      const file = event.dataTransfer?.files[0];
      if (file) onFile(file);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      dragDepthRef.current = 0;
      setDragging(false);
    };
  }, [disabled, onFile]);

  return dragging;
}
