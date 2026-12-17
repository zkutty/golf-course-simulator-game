import { useLayoutEffect, useRef } from "react";
import type { Course, World } from "../game/models/types";
import { ContentLibraryPanelContent } from "./ContentLibraryPanelContent";

export type ContentLibraryPanelProps = {
  course: Course;
  world: World;
  onTestPlay: (testRun: { course: Course; world: World }) => void;
  onClose: () => void;
};

export function ContentLibraryPanel(props: ContentLibraryPanelProps) {
  const openerRef = useRef<HTMLElement | null>(null);
  const openerCapturedRef = useRef(false);
  const focusReturnFrameRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (focusReturnFrameRef.current !== null) {
      window.cancelAnimationFrame(focusReturnFrameRef.current);
      focusReturnFrameRef.current = null;
    }
    if (!openerCapturedRef.current) {
      openerRef.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
      openerCapturedRef.current = true;
    }
    return () => {
      const opener = openerRef.current;
      if (opener?.isConnected) {
        focusReturnFrameRef.current = window.requestAnimationFrame(() => {
          focusReturnFrameRef.current = null;
          if (opener.isConnected) opener.focus({ preventScroll: true });
        });
      }
    };
  }, []);

  return <ContentLibraryPanelContent {...props} />;
}
