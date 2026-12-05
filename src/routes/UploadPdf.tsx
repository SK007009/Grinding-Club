import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { enterFullscreen } from "../lib/fullscreen";
import {
  MAX_PDF_BYTES,
  renderPdfToJpeg,
  type RenderedPage,
} from "../lib/pdfRender";
import {
  MAX_EXTRACT_PAGES,
  buildPaper,
  draftsFromExtraction,
  parseAnswerKey,
  type DraftQuestion,
  type ExtractedQuestion,
} from "../lib/pdfExtraction";
import {
  PaywallError,
  quotaFromProfile,
  saveCustomTest,
  type PdfQuota,
} from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import { savePaperFromQuestions } from "../lib/indexedDb";
import { registerLocalPaper } from "../lib/localPapers";
import { usePaywall } from "../components/paywall/PaywallProvider";
import { DiagramCropper } from "../components/upload/DiagramCropper";
import { DraftEditor } from "../components/upload/DraftEditor";
import { ThemeToggle } from "../components/layout/ThemeToggle";

interface ApiQuota {
  used?: number;
  limit?: number;
  tier?: "free" | "pro";
}

function quotaFromApi(input: ApiQuota | undefined): PdfQuota | undefined {
  if (!input) return undefined;
  return {
    allowed: false,
    used: typeof input.used === "number" ? input.used : 0,
    limit: typeof input.limit === "number" ? input.limit : 3,
    tier: input.tier === "pro" ? "pro" : "free",
    isGuest: false,
  };
}

export default function UploadPdf() {
  const navigate = useNavigate();
  const { showPaywall } = usePaywall();
  const {
    user,
    profile,
    session,
    loading: authLoading,
    refreshProfile,
    openAuthModal,
  } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<RenderedPage[]>([]);
  const [pageCount, setPageCount] = useState(0);
  const [rendering, setRendering] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [dragActive, setDragActive] = useState(false);

  const [rangeStart, setRangeStart] = useState(1);
  const [rangeEnd, setRangeEnd] = useState(1);
  const [extracting, setExtracting] = useState(false);
  const [scanProgress, setScanProgress] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<DraftQuestion[] | null>(null);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [cropPage, setCropPage] = useState(1);
  const [answerKeyInput, setAnswerKeyInput] = useState("");
  const [keyMessage, setKeyMessage] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const quota = quotaFromProfile(profile);
  const isPro = profile?.plan_tier === "pro";

  const clampedStart = Math.min(Math.max(rangeStart, 1), pageCount || 1);
  const clampedEnd = Math.min(Math.max(rangeEnd, clampedStart), pageCount || 1);
  const rangePages = useMemo(
    () =>
      pages.filter(
        (page) => page.pageNumber >= clampedStart && page.pageNumber <= clampedEnd,
      ),
    [pages, clampedStart, clampedEnd],
  );

  const selectedDraft =
    drafts?.find((draft) => draft.id === selectedDraftId) ?? drafts?.[0] ?? null;

  const acceptFile = async (selected: File) => {
    setError(null);
    setDrafts(null);
    setPages([]);
    setPageCount(0);
    setFile(null);

    if (selected.size > MAX_PDF_BYTES) {
      setError("This PDF is larger than 15 MB. Compress it and try again.");
      return;
    }
    if (
      selected.type !== "application/pdf" &&
      !selected.name.toLowerCase().endsWith(".pdf")
    ) {
      setError("Please choose a PDF file.");
      return;
    }

    setFile(selected);
    setRendering(true);
    setProgress({ done: 0, total: 0 });

    try {
      const rendered = await renderPdfToJpeg(selected, (done, total) =>
        setProgress({ done, total }),
      );
      setPages(rendered.pages);
      setPageCount(rendered.pageCount);
      setRangeStart(1);
      setRangeEnd(Math.min(rendered.pageCount, 5));
      setCropPage(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read this PDF.");
      setFile(null);
    } finally {
      setRendering(false);
    }
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (selected) void acceptFile(selected);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const selected = event.dataTransfer.files?.[0];
    if (selected) void acceptFile(selected);
  };

  const extract = async () => {
    setError(null);

    if (!file || pages.length === 0) {
      setError("Upload and render a PDF first.");
      return;
    }
    if (!session?.access_token) {
      openAuthModal("signin");
      return;
    }
    if (rangePages.length === 0) {
      setError("Choose a valid page range.");
      return;
    }
    if (rangePages.length > MAX_EXTRACT_PAGES) {
      setError(
        `Select at most ${MAX_EXTRACT_PAGES} pages per extraction and scan longer papers in ranges.`,
      );
      return;
    }
    if (!quota.allowed) {
      showPaywall("pdf_limit", quota);
      return;
    }

    setExtracting(true);
    setScanProgress(null);
    let consumedQuota = false;

    try {
      const collected: ExtractedQuestion[] = [];

      // Two pages per request keeps every function invocation under the
      // serverless body limit while still halving the number of round trips.
      for (let start = 0; start < rangePages.length; start += 2) {
        const batch = rangePages.slice(start, start + 2);
        const firstPage = batch[0].pageNumber;
        const lastPage = batch[batch.length - 1].pageNumber;
        const pagesLabel =
          batch.length === 1
            ? `page ${firstPage}`
            : `pages ${firstPage}–${lastPage}`;
        setScanProgress(`Scanning ${pagesLabel} of ${clampedEnd}...`);

        const response = await fetch("/api/parse-pdf", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            fileName: file.name,
            pages: batch.map((page) => page.pageNumber),
            images: batch.map((page) => ({
              page: page.pageNumber,
              data: page.dataUrl.split(",")[1] ?? "",
            })),
            isFirstBatch: start === 0,
          }),
        });

        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
          questions?: ExtractedQuestion[];
          quota?: ApiQuota;
        };

        if (response.status === 401) {
          setError("Your session has expired. Sign in again to continue.");
          return;
        }
        if (response.status === 402) {
          showPaywall("pdf_limit", quotaFromApi(payload.quota));
          return;
        }
        if (!response.ok) {
          throw new Error(
            payload.error ?? `Extraction failed (HTTP ${response.status}).`,
          );
        }
        if (!payload.questions?.length) {
          throw new Error(
            `No questions were extracted from ${pagesLabel}.`,
          );
        }

        collected.push(...payload.questions);
        if (start === 0) consumedQuota = true;
      }

      if (collected.length === 0) {
        throw new Error("No questions were extracted from those pages.");
      }

      const nextDrafts = draftsFromExtraction(collected);
      setDrafts(nextDrafts);
      setSelectedDraftId(nextDrafts[0]?.id ?? null);
      setCropPage(clampedStart);
      setAnswerKeyInput("");
      setKeyMessage(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Extraction failed.");
    } finally {
      // One PDF consumes one parse; the server increments only the first batch.
      if (consumedQuota) {
        try {
          await refreshProfile();
        } catch {
          // The quota badge can refresh later; never leave the form stuck.
        }
      }
      setExtracting(false);
      setScanProgress(null);
    }
  };

  const updateDraft = (id: string, patch: Partial<DraftQuestion>) => {
    setDrafts((prev) =>
      prev ? prev.map((draft) => (draft.id === id ? { ...draft, ...patch } : draft)) : prev,
    );
  };

  const attachDiagram = (dataUrl: string) => {
    if (!selectedDraft) return;
    updateDraft(selectedDraft.id, {
      hasDiagram: true,
      diagram: {
        src: dataUrl,
        alt: `Diagram for question ${selectedDraft.qNum}`,
        caption: `Cropped from page ${cropPage}`,
      },
    });
  };

  const applyAnswerKey = () => {
    const answers = parseAnswerKey(answerKeyInput);
    const count = Object.keys(answers).length;
    if (count === 0) {
      setKeyMessage('No entries found. Use a format like "1:A, 2:C, 3:42".');
      return;
    }
    setDrafts((prev) =>
      prev
        ? prev.map((draft) =>
            answers[draft.qNum] !== undefined
              ? { ...draft, answer: answers[draft.qNum] }
              : draft,
          )
        : prev,
    );
    setKeyMessage(
      `Applied ${count} answer${count === 1 ? "" : "s"} by question number.`,
    );
  };

  const launch = async () => {
    if (!drafts?.length || !file) return;
    setError(null);
    // Fullscreen must start inside the click gesture, before any awaiting.
    void enterFullscreen();

    const blank = drafts.find((draft) => !draft.statementLatex.trim());
    if (blank) {
      setError(`Question ${blank.qNum} has an empty statement.`);
      return;
    }

    setLaunching(true);
    try {
      const paper = buildPaper(drafts, file.name.replace(/\.pdf$/i, ""));
      // Free tier: IndexedDB only. Pro additionally syncs to Supabase.
      await savePaperFromQuestions(paper, file.name);
      registerLocalPaper(paper);

      if (profile?.plan_tier === "pro") {
        try {
          await saveCustomTest(
            {
              id: paper.paperId,
              title: paper.title,
              questions_json: paper.questions,
            },
            profile,
          );
        } catch (err) {
          if (err instanceof PaywallError) {
            showPaywall(err.reason, err.quota);
            return;
          }
          setError(
            "Saved on this device, but cloud sync failed. Try launching again to retry.",
          );
          return;
        }
      }

      void enterFullscreen();
      navigate(`/test/${paper.paperId}?fresh=1`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this test.");
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div className="min-h-screen bg-twilight-bg">
      <header className="bg-twilight-obsidian text-twilight-ink">
        <div className="mx-auto flex w-full max-w-[1400px] items-center gap-3 px-4 py-2.5">
          <Link
            to="/"
            aria-label="Back to dashboard"
            className="rounded-sm border border-twilight-edge px-2 py-1 text-[12px] text-twilight-body hover:bg-twilight-surface hover:text-twilight-ink"
          >
            ‹
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-[14px] font-semibold">
              Custom PDF Test Generator
            </h1>
            <p className="text-[10.5px] uppercase tracking-[0.14em] text-twilight-faint">
              Upload · Extract · Review · Launch CBT
            </p>
          </div>

          <div className="ml-auto flex items-center gap-2 text-[11px]">
            <ThemeToggle />
            <span className="hidden text-twilight-muted sm:inline">
              {isPro ? "Pro plan" : user ? "Free plan" : "Sign in required"}
            </span>
            <span className="rounded-sm border border-twilight-edge bg-twilight-surface px-2 py-1 font-mono text-[11px]">
              {profile
                ? isPro
                  ? `${quota.used} PDFs`
                  : `${Math.min(quota.used, quota.limit)}/${quota.limit} PDFs`
                : "—"}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] px-3 py-3">
        {error && (
          <p className="mb-3 rounded-sm border border-state-not-answered/40 bg-state-not-answered/5 px-3 py-2 text-[12.5px] text-state-not-answered">
            {error}
          </p>
        )}

        {authLoading ? (
          <p className="rounded-sm border border-twilight-line bg-twilight-surface px-3 py-2 text-[12px] text-twilight-muted shadow-cbt">
            Checking session…
          </p>
        ) : !user ? (
          <section className="mx-auto max-w-xl rounded-sm border border-twilight-line bg-twilight-surface p-5 shadow-cbt">
            <h2 className="text-[13px] font-bold uppercase tracking-wide text-twilight-gold">
              Sign in required
            </h2>
            <p className="mt-2 text-[12.5px] leading-6 text-twilight-body">
              The PDF generator runs through a server-side vision pipeline, so it
              needs a signed-in student to verify your JWT and enforce{" "}
              <code className="font-mono text-[11.5px]">
                pdf_parses_used &lt; pdf_parse_limit
              </code>{" "}
              (unlimited for Pro).
            </p>
            <p className="mt-1 text-[11.5px] text-twilight-muted">
              Free accounts include 3 PDF imports. You can still take every PYQ
              mock as a guest.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openAuthModal("signin")}
                className="cbt-btn-primary px-4 py-2"
              >
                Sign In / Sign Up
              </button>
              <Link to="/" className="cbt-btn-secondary px-4 py-2">
                Back to dashboard
              </Link>
            </div>
          </section>
        ) : drafts ? (
          <ReviewStep
            drafts={drafts}
            selectedDraft={selectedDraft}
            rangePages={rangePages.length ? rangePages : pages}
            pages={pages}
            cropPage={cropPage}
            onCropPageChange={setCropPage}
            onAttachDiagram={attachDiagram}
            onSelectDraft={setSelectedDraftId}
            onUpdateDraft={updateDraft}
            answerKeyInput={answerKeyInput}
            onAnswerKeyInput={setAnswerKeyInput}
            onApplyAnswerKey={applyAnswerKey}
            keyMessage={keyMessage}
            launching={launching}
            onLaunch={launch}
            onStartOver={() => {
              setDrafts(null);
              setSelectedDraftId(null);
              setAnswerKeyInput("");
              setKeyMessage(null);
              setError(null);
            }}
          />
        ) : (
          <section className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-3">
              <div className="rounded-sm border border-twilight-line bg-twilight-surface p-4 shadow-cbt">
                <h2 className="text-[12.5px] font-bold uppercase tracking-wide text-twilight-gold">
                  1 · Upload a PDF
                </h2>
                <p className="mt-1 text-[11.5px] text-twilight-muted">
                  Max 15 MB. Pages are rendered in your browser at 1.5× and uploaded
                  as compressed JPEGs — the server never parses the PDF.
                </p>

                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`mt-3 flex cursor-pointer flex-col items-center justify-center rounded-sm border-2 border-dashed px-4 py-9 text-center transition-colors ${
                    dragActive
                      ? "border-twilight-gold bg-twilight-gold/5"
                      : "border-twilight-edge bg-twilight-sunken/50 hover:border-twilight-gold/60 hover:bg-twilight-surface"
                  }`}
                >
                  <span aria-hidden className="text-2xl text-twilight-muted/40">
                    ⤒
                  </span>
                  <p className="mt-1.5 text-[13px] font-medium text-twilight-ink">
                    {file ? file.name : "Drop a PDF here or click to choose"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-twilight-faint">
                    {rendering
                      ? `Rendering page ${progress.done} of ${progress.total || "…"}…`
                      : file
                        ? `${pageCount} pages rendered`
                        : "PDF only · up to 15 MB"}
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={handleFileInput}
                  />
                </div>

                {rendering && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-twilight-surface">
                    <div
                      className="h-full rounded-full bg-twilight-gold transition-all"
                      style={{
                        width: `${
                          progress.total
                            ? Math.round((progress.done / progress.total) * 100)
                            : 4
                        }%`,
                      }}
                    />
                  </div>
                )}
              </div>

              <div className="rounded-sm border border-twilight-line bg-twilight-surface p-4 shadow-cbt">
                <h2 className="text-[12.5px] font-bold uppercase tracking-wide text-twilight-gold">
                  2 · Choose pages &amp; extract
                </h2>
                <p className="mt-1 text-[11.5px] text-twilight-muted">
                  Scan up to {MAX_EXTRACT_PAGES} pages per extraction. Each extraction
                  uses one PDF parse from your quota.
                </p>

                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="text-[11.5px] font-medium text-twilight-body">
                    From
                    <input
                      type="number"
                      min={1}
                      max={pageCount || 1}
                      value={rangeStart}
                      onChange={(event) => setRangeStart(Number(event.target.value))}
                      className="ml-1.5 w-20 rounded-sm border border-twilight-edge px-2 py-1.5 text-[12.5px] focus:border-twilight-gold focus:outline-none"
                    />
                  </label>
                  <label className="text-[11.5px] font-medium text-twilight-body">
                    To
                    <input
                      type="number"
                      min={1}
                      max={pageCount || 1}
                      value={rangeEnd}
                      onChange={(event) => setRangeEnd(Number(event.target.value))}
                      className="ml-1.5 w-20 rounded-sm border border-twilight-edge px-2 py-1.5 text-[12.5px] focus:border-twilight-gold focus:outline-none"
                    />
                  </label>
                  <span className="text-[11px] text-twilight-faint">
                    of {pageCount || "—"} pages · {rangePages.length} selected
                  </span>

                  <button
                    type="button"
                    onClick={extract}
                    disabled={!file || rendering || extracting}
                    className="cbt-btn-primary ml-auto px-4 py-2"
                  >
                    {extracting ? "Extracting…" : "Extract Questions"}
                  </button>
                </div>

                {extracting && scanProgress && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="mt-2 text-[11.5px] font-medium text-twilight-gold"
                  >
                    {scanProgress}
                  </p>
                )}

                {rangePages.length > 0 && (
                  <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
                    {rangePages.slice(0, MAX_EXTRACT_PAGES).map((page) => (
                      <figure
                        key={page.pageNumber}
                        className="shrink-0 rounded-sm border border-twilight-line bg-twilight-surface p-1"
                      >
                        <img
                          src={page.dataUrl}
                          alt={`Page ${page.pageNumber}`}
                          className="h-24 w-auto object-contain"
                        />
                        <figcaption className="mt-0.5 text-center font-mono text-[10px] text-twilight-faint">
                          {page.pageNumber}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <aside className="space-y-3">
              <div className="rounded-sm border border-twilight-line bg-twilight-surface p-3 shadow-cbt">
                <h3 className="text-[11px] font-bold uppercase tracking-wide text-twilight-faint">
                  How it works
                </h3>
                <ol className="mt-2 space-y-1.5 text-[11.5px] leading-5 text-twilight-body">
                  <li>1. PDF pages rasterise locally at 1.5×.</li>
                  <li>2. The server verifies your JWT and quota.</li>
                  <li>3. Vision AI extracts questions as strict JSON.</li>
                  <li>4. Fix LaTeX, crop figures, paste the answer key.</li>
                  <li>5. Launch the NTA CBT runner.</li>
                </ol>
              </div>
              <div className="rounded-sm border border-twilight-line bg-twilight-surface p-3 shadow-cbt">
                <h3 className="text-[11px] font-bold uppercase tracking-wide text-twilight-faint">
                  Storage
                </h3>
                <p className="mt-1.5 text-[11.5px] leading-5 text-twilight-body">
                  Free: saved to this browser (IndexedDB). Pro: also synced to your
                  Supabase account for cross-device access.
                </p>
              </div>
            </aside>
          </section>
        )}
      </main>
    </div>
  );
}

interface ReviewStepProps {
  drafts: DraftQuestion[];
  selectedDraft: DraftQuestion | null;
  rangePages: RenderedPage[];
  pages: RenderedPage[];
  cropPage: number;
  onCropPageChange: (page: number) => void;
  onAttachDiagram: (dataUrl: string) => void;
  onSelectDraft: (id: string) => void;
  onUpdateDraft: (id: string, patch: Partial<DraftQuestion>) => void;
  answerKeyInput: string;
  onAnswerKeyInput: (value: string) => void;
  onApplyAnswerKey: () => void;
  keyMessage: string | null;
  launching: boolean;
  onLaunch: () => void;
  onStartOver: () => void;
}

function ReviewStep({
  drafts,
  selectedDraft,
  rangePages,
  pages,
  cropPage,
  onCropPageChange,
  onAttachDiagram,
  onSelectDraft,
  onUpdateDraft,
  answerKeyInput,
  onAnswerKeyInput,
  onApplyAnswerKey,
  keyMessage,
  launching,
  onLaunch,
  onStartOver,
}: ReviewStepProps) {
  const answered = drafts.filter((draft) => draft.answer.trim() !== "").length;
  const cropPageData =
    pages.find((page) => page.pageNumber === cropPage) ?? rangePages[0] ?? null;
  const pageOptions = (rangePages.length ? rangePages : pages).map(
    (page) => page.pageNumber,
  );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-sm border border-twilight-line bg-twilight-surface px-3 py-2 shadow-cbt">
        <h2 className="text-[12px] font-bold uppercase tracking-wide text-twilight-gold">
          Quick Review &amp; Answer Key
        </h2>
        <span className="rounded-[2px] bg-twilight-surface px-1.5 py-0.5 text-[10.5px] font-semibold text-twilight-gold">
          {drafts.length} questions
        </span>
        <span className="text-[11px] text-twilight-muted">
          {answered}/{drafts.length} answers set
        </span>
        <button
          type="button"
          onClick={onStartOver}
          className="ml-auto text-[11.5px] font-medium text-twilight-gold hover:underline"
        >
          Start over
        </button>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="space-y-3 lg:sticky lg:top-3 lg:self-start">
          <div className="rounded-sm border border-twilight-line bg-twilight-surface p-3 shadow-cbt">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wide text-twilight-faint">
                Source page · crop a figure
              </h3>
              <label className="text-[11px] text-twilight-muted">
                Page
                <select
                  value={cropPage}
                  onChange={(event) => onCropPageChange(Number(event.target.value))}
                  className="ml-1 rounded-sm border border-twilight-line px-1.5 py-0.5 font-mono text-[11px] focus:border-twilight-gold focus:outline-none"
                >
                  {pageOptions.map((page) => (
                    <option key={page} value={page}>
                      {page}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="mt-2">
              <DiagramCropper
                page={cropPageData}
                targetLabel={selectedDraft ? `Q${selectedDraft.qNum}` : "the selected question"}
                onAttach={onAttachDiagram}
              />
            </div>
          </div>

          <div className="rounded-sm border border-twilight-line bg-twilight-surface p-3 shadow-cbt">
            <h3 className="text-[11px] font-bold uppercase tracking-wide text-twilight-faint">
              Paste answer key
            </h3>
            <p className="mt-1 text-[11px] text-twilight-muted">
              Format: <code className="font-mono">1:A, 2:C, 3:42</code>
            </p>
            <textarea
              value={answerKeyInput}
              onChange={(event) => onAnswerKeyInput(event.target.value)}
              rows={3}
              placeholder="1:A, 2:C, 3:42"
              className="mt-1.5 w-full resize-y rounded-sm border border-twilight-edge px-2 py-1.5 font-mono text-[12px] focus:border-twilight-gold focus:outline-none focus:ring-2 focus:ring-twilight-gold/20"
            />
            <div className="mt-1.5 flex items-center gap-2">
              <button
                type="button"
                onClick={onApplyAnswerKey}
                className="cbt-btn-secondary px-3 py-1.5 text-[12px]"
              >
                Apply key
              </button>
              {keyMessage && (
                <p className="text-[11px] text-twilight-muted">{keyMessage}</p>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          {drafts.map((draft) => (
            <DraftEditor
              key={draft.id}
              draft={draft}
              selected={draft.id === selectedDraft?.id}
              onSelect={() => onSelectDraft(draft.id)}
              onChange={(patch) => onUpdateDraft(draft.id, patch)}
            />
          ))}
        </div>
      </div>

      <div className="sticky bottom-0 z-10 mt-3 flex flex-wrap items-center gap-3 rounded-sm border border-twilight-line bg-twilight-surface px-3 py-2.5 shadow-[0_-2px_8px_rgba(15,23,42,0.06)]">
        <p className="text-[11.5px] text-twilight-muted">
          {drafts.length} questions · {answered} answered · saved to this browser on
          launch
        </p>
        <button
          type="button"
          onClick={onLaunch}
          disabled={launching}
          className="cbt-btn-primary ml-auto px-5 py-2"
        >
          {launching ? "Saving…" : `Launch NTA CBT Test (${drafts.length})`}
        </button>
      </div>
    </div>
  );
}
