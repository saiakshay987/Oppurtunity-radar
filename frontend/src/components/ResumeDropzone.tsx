import { Check, FileText } from "lucide-react";
import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { ApiError, useUploadResume } from "@/api/client";
import type { Profile } from "@/api/types";
import { relative } from "@/lib/format";
import { rescoreToast } from "@/lib/rescore";
import { DotSpinner } from "./ui/DotSpinner";
import { PixelArt } from "./ui/PixelArt";
import { useQueryClient } from "@tanstack/react-query";

const MAX_BYTES = 10 * 1024 * 1024;

export function ResumeDropzone({ profile }: { profile: Profile }) {
  const input = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const [over, setOver] = useState(false);
  const [pct, setPct] = useState(0);
  const upload = useUploadResume();

  function handle(file: File | undefined) {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return void toast.error("That's not a PDF", { description: "Please choose a .pdf resume." });
    if (file.size > MAX_BYTES) return void toast.error("File too large", { description: "Resumes can be up to 10 MB." });
    setPct(0);
    upload.mutate(
      { file, onProgress: setPct },
      {
        onSuccess: (p) => {
          toast.success("Resume parsed", { description: `${p.skills.length} skills detected from ${file.name}` });
          rescoreToast(qc);
        },
        onError: (e) => toast.error("Upload failed", { description: e instanceof ApiError ? e.detail : "Couldn't reach the backend. Is it running?" }),
      },
    );
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    handle(e.dataTransfer.files[0]);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      input.current?.click();
    }
  }

  const busy = upload.isPending;

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload resume PDF. Drop a file here or press Enter to browse."
        aria-busy={busy}
        onClick={() => !busy && input.current?.click()}
        onKeyDown={onKey}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={`relative flex min-h-[184px] cursor-pointer flex-col items-center justify-center gap-2.5 border border-dashed px-4 py-6 text-center ${over ? "border-fg bg-fg text-bg" : "border-fg-subtle bg-bg hover:bg-fg hover:text-bg"}`}
      >
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            handle(e.target.files?.[0]);
            e.target.value = ""; // allow re-selecting the same file
          }}
        />
        {busy ? (
          <div className="w-full max-w-xs">
            <DotSpinner className="mx-auto mb-3" />
            <p className="caps text-[11px] font-medium">{pct < 100 ? "Uploading…" : "Extracting skills…"}</p>
            {/* segmented progress: 20 blocks */}
            <div
              role="progressbar"
              aria-label="Upload progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className="mt-3 flex gap-[3px]"
            >
              {Array.from({ length: 20 }, (_, i) => (
                <span key={i} className={`h-2.5 flex-1 ${i < Math.round(pct / 5) ? "bg-current" : "border border-current opacity-40"}`} />
              ))}
            </div>
            <p className="dm dm-sm mt-2 text-[20px]">{pct}%</p>
          </div>
        ) : (
          <>
            <PixelArt name="upload" cell={5} />
            <p className="mt-1 text-[13px] font-medium">{over ? "Drop it!" : "Drag & drop your resume PDF"}</p>
            <p className={`text-[12px] ${over ? "text-bg" : "text-fg-subtle"}`}>or click to browse · PDF up to 10 MB</p>
          </>
        )}
      </div>

      {profile.resume_filename && (
        <div className="mt-4 flex items-start gap-3 border border-line p-3">
          <FileText className="mt-0.5 size-5 shrink-0 text-fg-muted" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 truncate text-[13px] font-medium">
              {profile.resume_filename}
              <Check className="size-3.5 shrink-0" aria-label="Parsed" />
            </p>
            {profile.resume_uploaded_at && (
              <p className="text-[12px] text-fg-subtle">Uploaded {relative(profile.resume_uploaded_at)}</p>
            )}
            {profile.resume_text_preview && (
              <p className="mt-1.5 line-clamp-3 text-[12px] leading-relaxed text-fg-muted">{profile.resume_text_preview}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
