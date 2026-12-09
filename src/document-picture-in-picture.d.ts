/**
 * Document Picture-in-Picture (Chrome/Edge 116+) — in TS 7 noch nicht in
 * lib.dom, also hier typisiert. Spec: https://w3c.github.io/document-picture-in-picture/
 */
interface DocumentPictureInPicture extends EventTarget {
  /** Das PiP-Fenster, null wenn keines offen ist. */
  readonly window: Window | null;
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
}

interface Window {
  documentPictureInPicture?: DocumentPictureInPicture;
}
