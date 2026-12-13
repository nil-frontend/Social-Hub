"use client";

import React from "react";
import { X, Link2, CheckCircle2, AlertTriangle } from "lucide-react";

interface HostedUrlGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HostedUrlGuideModal: React.FC<HostedUrlGuideModalProps> = ({
  isOpen,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/45 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-lg max-h-[90dvh] flex flex-col rounded-[6px] border border-[#e5e7eb] shadow-[0_24px_60px_rgba(17,24,39,0.2)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#e5e7eb] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-[4px] bg-[#f3f4f6] border border-[#e5e7eb] flex items-center justify-center text-[#111827]">
              <Link2 className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold text-[#111827]">
                How to Get a Hosted Video URL (&gt; 50 MB Instagram &amp; Facebook)
              </h3>
              <p className="text-[11.5px] text-[#6b7280]">
                Avoids Supabase Storage caps and large browser upload timeouts for Instagram &amp; Facebook
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="p-1 rounded-[4px] text-[#6b7280] hover:text-[#111827] hover:bg-[#f3f4f6] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Option 1: Google Drive */}
          <div className="space-y-2">
            <h4 className="text-[12.5px] font-semibold text-[#111827] uppercase tracking-wider">
              Method 1: Google Drive (Public Viewer Link)
            </h4>
            <div className="space-y-2 text-[12px] text-[#374151]">
              <div className="p-3 rounded-[6px] border border-[#e5e7eb] bg-[#fafafa] space-y-1.5">
                <p>
                  <strong>1. Upload</strong> your MP4 to Google Drive and right-click{" "}
                  <strong>Share</strong> (no Edit access needed).
                </p>
                <p>
                  <strong>2. Change General Access</strong> from <em>Restricted</em> to{" "}
                  <strong>Anyone with the link</strong> with role set to{" "}
                  <strong>Viewer</strong>.
                </p>
                <p>
                  <strong>3. Copy Link</strong> (looks like{" "}
                  <code className="px-1 py-0.5 bg-white border border-[#e5e7eb] rounded text-[11px]">
                    https://drive.google.com/file/d/.../view
                  </code>
                  ), paste it in Social-Hub, and click <strong>Verify URL</strong>.
                </p>
              </div>

              <div className="p-3 rounded-[6px] bg-amber-50 border border-amber-200 flex items-start gap-2 text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong>Important Google Drive note:</strong> For some files over ~25–100 MB,
                  Google Drive shows an HTML <em>&quot;can&apos;t scan for viruses&quot;</em> confirmation page
                  instead of streaming the raw MP4. If <strong>Verify URL</strong> reports an HTML
                  page, use <strong>Dropbox</strong> or a direct CDN MP4 link below.
                </p>
              </div>
            </div>
          </div>

          {/* Option 2: Dropbox & Direct CDN */}
          <div className="space-y-2">
            <h4 className="text-[12.5px] font-semibold text-[#111827] uppercase tracking-wider">
              Method 2: Dropbox or Direct CDN Link (Most Reliable)
            </h4>
            <div className="p-3 rounded-[6px] border border-[#e5e7eb] bg-[#fafafa] space-y-1.5 text-[12px] text-[#374151]">
              <p>
                <strong>Dropbox:</strong> Upload video → click <strong>Share → Copy link</strong>{" "}
                and paste it here. Social-Hub automatically converts{" "}
                <code className="px-1 py-0.5 bg-white border border-[#e5e7eb] rounded text-[11px]">
                  ?dl=0
                </code>{" "}
                to{" "}
                <code className="px-1 py-0.5 bg-white border border-[#e5e7eb] rounded text-[11px]">
                  ?raw=1
                </code>{" "}
                so Instagram streams the MP4 directly (even above 100 MB).
              </p>
              <p>
                <strong>Cloudflare R2 / S3 / Direct MP4:</strong> Any public{" "}
                <code className="px-1 py-0.5 bg-white border border-[#e5e7eb] rounded text-[11px]">
                  https://.../*.mp4
                </code>{" "}
                URL passes live reachability validation immediately.
              </p>
            </div>
          </div>

          <div className="p-3 rounded-[6px] bg-emerald-50 border border-emerald-200 flex items-start gap-2 text-[12px] text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Clicking <strong>Verify URL</strong> tests from our server that the link returns{" "}
              <span className="font-mono">HTTP 200/206</span> and a real{" "}
              <span className="font-mono">video/*</span> stream before Meta attempts to pull it.
            </p>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#e5e7eb] bg-[#f9fafb] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-[4px] bg-[#111827] text-white text-[12.5px] font-semibold hover:bg-[#1f2937] cursor-pointer"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};
