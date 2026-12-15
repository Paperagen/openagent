"use client";

import { useEffect, useRef, useState } from "react";
import { Terminal as TerminalIcon } from "lucide-react";

export function HeroVideo() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const initializedRef = useRef(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || hasError) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );

    if (reducedMotion.matches) {
      video.pause();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting && !reducedMotion.matches) {
          void video.play().catch(() => {
            // Autoplay may be blocked by browser policy; native controls remain usable.
          });
        } else {
          video.pause();
        }
      },
      { threshold: 0.25 }
    );

    observer.observe(video);

    function onMotionChange() {
      if (!video) return;
      if (reducedMotion.matches) {
        video.pause();
      }
    }

    reducedMotion.addEventListener("change", onMotionChange);

    return () => {
      observer.disconnect();
      reducedMotion.removeEventListener("change", onMotionChange);
    };
  }, [hasError]);

  return (
    <div className="terminal-dark overflow-hidden rounded-xl border border-border bg-[#0d0d0d] shadow-lg">
      <div className="flex items-center justify-between border-b border-border bg-[#121212] px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <TerminalIcon className="size-3.5 text-link" aria-hidden="true" />
          <span className="font-mono">openagent --approval suggest</span>
        </div>
        <span className="font-mono text-[11px] text-mode-build">
          BUILD · nord
        </span>
      </div>

      {hasError ? (
        <div className="flex aspect-video flex-col items-center justify-center gap-3 p-6 text-center">
          <TerminalIcon className="size-8 text-primary" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">
            OpenAgent terminal session preview
          </p>
          <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
            The demo recording at <code>/demo-openagent.mp4</code> could not be
            loaded. Run <code>npx @anirudhmkdev/openagent</code> in your
            terminal to try it live.
          </p>
        </div>
      ) : (
        <div className="relative aspect-video w-full bg-[#14181f]">
          <video
            ref={videoRef}
            className="h-full w-full object-cover"
            src="/demo-openagent.mp4"
            poster="/demo-poster.jpg"
            muted
            loop
            playsInline
            controls
            preload="metadata"
            aria-label="OpenAgent terminal session demo showing exploration, diffs, and mode switching"
            onLoadedMetadata={(e) => {
              const video = e.currentTarget;
              if (
                !initializedRef.current &&
                Number.isFinite(video.duration) &&
                video.duration > 5
              ) {
                initializedRef.current = true;
                video.currentTime = 4.2;
              }
            }}
            onError={() => setHasError(true)}
          />
        </div>
      )}
    </div>
  );
}
