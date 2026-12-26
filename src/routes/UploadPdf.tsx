import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { enterFullscreen } from "../lib/fullscreen";
import { cropPdfRegions, renderPdfToJpeg, type RenderedPage } from "../lib/pdfRender";
import { mergeLayoutFragments, type PdfRegion } from "../lib/pdfLayout";
import type { OptionId } from "../types";
import {
  MAX_EXTRACT_PAGES,
  OPTION_IDS,
  batchPageImages,
  buildPaper,
  draftsFromExtraction,
  draftsFromPaper,
  estimateDurationMinutes,
  flaggedQuestionNumbers,
  mergeExtractedAnswerKeys,
  normalizeAnswerKeyAnswer,
  normalizeExtraction,
  parseAnswerKey,
  parseExtractionJson,
  resolvePaperConfig,
  reviewWarnings,
  validatePdfFile,
  type DraftQuestion,
  type ExtractedQuestion,
} from "../lib/pdfExtraction";
import {
  canUseCloudSync,
  PaywallError,
  quotaFromApiPayload,
  quotaFromProfile,
  quotaRemaining,
  resolveEffectiveTier,
  saveCustomTest,
  type ApiQuotaPayload,
} from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import {
  deletePaper,
  getPaper,
  listPaperSummaries,
  savePaperFromQuestions,
  type PaperSummary,
} from "../lib/indexedDb";
import { registerLocalPaper } from "../lib/localPapers";
import { usePaywall } from "../components/paywall/PaywallProvider";
import { DiagramCropper } from "../components/upload/DiagramCropper";
import { DraftEditor } from "../components/upload/DraftEditor";
import { SiteHeader } from "../components/layout/SiteHeader";
import { Skeleton } from "../components/feedback/Skeleton";
import { useToast } from "../components/feedback/ToastProvider";

export default function UploadPdf() {
  const navigate = useNavigate();
  const { showPaywall } = usePaywall();
  const { notify } = useToast();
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
  const [paperTitle, setPaperTitle] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(0);
  const [markingCorrect, setMarkingCorrect] = useState(4);
  const [markingIncorrect, setMarkingIncorrect] = useState(-1);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [cropPage, setCropPage] = useState(1);
  const [answerKeyInput, setAnswerKeyInput] = useState("");
  const [keyMessage, setKeyMessage] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [savedPapers, setSavedPapers] = useState<PaperSummary[]>([]);
  const [savedPapersLoading, setSavedPapersLoading] = useState(true);
  const [editingPaperId, setEditingPaperId] = useState<string | null>(null);

  const quota = quotaFromProfile(profile);
  const tier = resolveEffectiveTier(profile);
  const cloudSync = canUseCloudSync(profile);
  const planLabel = !user
    ? "Sign in required"
    : tier === "pro"
      ? "Pro trial"
      : tier === "pro_plus"
        ? "Pro Plus"
        : tier === "ultra"
          ? "Ultra"
          : "Starter plan";
  const quotaLabel = !profile
    ? "—"
    : tier === "ultra"
      ? `${quota.used} PDFs · unlimited`
      : `${quotaRemaining(quota) ?? 0}/${quota.limit} PDFs`;

  useEffect(() => {
    let active = true;
    listPaperSummaries()
      .then((rows) => {
        if (active) setSavedPapers(rows);
      })
      .catch(() => {
        if (active) setSavedPapers([]);
      })
      .finally(() => {
        if (active) setSavedPapersLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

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

    const validation = validatePdfFile(selected);
    if (!validation.ok) {
      setError(validation.message);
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
      // Default to the whole document; only a PDF longer than one extraction
      // pass is capped, so longer papers are still scanned in ranges.
      setRangeEnd(Math.max(1, Math.min(rendered.pageCount, MAX_EXTRACT_PAGES)));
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
    // Each tier has its own PDF-to-CBT allowance: Starter 3, Pro 10,
    // Pro Plus 30. Ultra is uncapped. Block only when the allowance is used.
    if (tier !== "ultra" && !quota.allowed) {
      showPaywall("pdf_limit", quota);
      return;
    }

    setExtracting(true);
    setScanProgress(null);
    let consumedQuota = false;
    let requestWasStarted = false;

    try {
      const collected: ExtractedQuestion[] = [];
      const collectedKeys: Record<string, string> = {};

      // Two pages per request keeps every function invocation under the
      // serverless body limit while still halving the number of round trips.
      // The batcher also enforces the base64 budget before any POST.
      const requestBatches = batchPageImages(rangePages);
      const jobId = crypto.randomUUID();
      for (let index = 0; index < requestBatches.length; index += 1) {
        const batch = requestBatches[index];
        const isFinalBatch = index === requestBatches.length - 1;
        const firstPage = batch[0].page;
        const lastPage = batch[batch.length - 1].page;
        const pagesLabel =
          batch.length === 1
            ? `page ${firstPage}`
            : `pages ${firstPage}–${lastPage}`;
        setScanProgress(`Scanning ${pagesLabel} of ${clampedEnd}...`);

        requestWasStarted = true;
        const response = await fetch("/api/parse-pdf", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            fileName: file.name,
            pages: batch.map((image) => image.page),
            images: batch,
            jobId,
            batchIndex: index,
            totalBatches: requestBatches.length,
            isFinalBatch,
            hasPriorQuestions: collected.length > 0,
          }),
        });

        const parsedJson = parseExtractionJson(await response.text());
        const payload = (Array.isArray(parsedJson)
          ? { questions: parsedJson }
          : parsedJson ?? {        }) as {
          error?: string;
          questions?: ExtractedQuestion[];
          answerKey?: Record<string, string>;
          quota?: ApiQuotaPayload;
        };

        if (response.status === 401) {
          setError("Your session has expired. Sign in again to continue.");
          return;
        }
        if (response.status === 402) {
          showPaywall("pdf_limit", quotaFromApiPayload(payload.quota));
          return;
        }
        if (!response.ok) {
          throw new Error(
            payload.error ?? `Extraction failed (HTTP ${response.status}).`,
          );
        }
        if (!payload.questions?.length) {
          // A blank final page is fine when earlier pages already produced
          // questions; only an overall empty scan is an error.
          const blankTail = isFinalBatch && collected.length > 0;
          if (!blankTail && !Object.keys(payload.answerKey ?? {}).length && !collected.length) {
            throw new Error(`No questions were extracted from ${pagesLabel}.`);
          }
        }

        collected.push(...(payload.questions ?? []));
        // Tail answer-key pages return `questions: []` plus this map; keep
        // accumulating it so standalone keys merge after the last batch.
        Object.assign(collectedKeys, payload.answerKey ?? {});
        // The first request reserves the import before calling the provider.
        if (index === 0) consumedQuota = true;
      }

      if (collected.length === 0) {
        throw new Error("No questions were extracted from those pages.");
      }

      let nextDrafts = mergeExtractedAnswerKeys(
        draftsFromExtraction(mergeLayoutFragments(normalizeExtraction(collected))),
        collectedKeys,
      );
      const cropRequests: Array<{ key: string; regions: PdfRegion[]; visual?: boolean }> = [];
      const allowedPages = new Set(rangePages.map((page) => page.pageNumber));
      const addCrop = (key: string, regions: PdfRegion[] | undefined, visual = false) => {
        const valid = regions?.filter((region) => allowedPages.has(region.page)) ?? [];
        if (valid.length) cropRequests.push({ key, regions: valid, visual });
      };
      for (const draft of nextDrafts) {
        addCrop(`${draft.id}:source`, draft.sourceRegions);
        addCrop(`${draft.id}:figure`, draft.visualRegions, true);
        for (const id of OPTION_IDS) {
          const region = draft.optionRegions?.[id];
          if (region) addCrop(`${draft.id}:${id}`, [region]);
        }
      }
      if (cropRequests.length) {
        try {
          const cropsNeedingReview = new Set<string>();
          const crops = await cropPdfRegions(file, cropRequests, (key) => cropsNeedingReview.add(key));
          nextDrafts = nextDrafts.map((draft) => {
            const figure = crops[`${draft.id}:figure`];
            const optionImages: Partial<Record<OptionId, string>> = {};
            for (const id of OPTION_IDS) {
              const image = crops[`${draft.id}:${id}`];
              if (image) optionImages[id] = image;
            }
            return {
              ...draft,
              sourceImage: crops[`${draft.id}:source`],
              ...(figure ? { hasDiagram: true, diagram: {
                src: figure, alt: `Source figure or table for question ${draft.qNum}`,
              } } : {}),
              optionImages,
              needsReview: Boolean(draft.needsReview || cropsNeedingReview.has(`${draft.id}:figure`) ||
                (draft.visualRegions?.length && !figure)),
            };
          });
        } catch {
          nextDrafts = nextDrafts.map((draft) => ({ ...draft, needsReview: true }));
        }
      }
      setDrafts(nextDrafts);
      setEditingPaperId(null);
      setPaperTitle(file.name.replace(/\.pdf$/i, ""));
      setDurationMinutes(estimateDurationMinutes(nextDrafts.length));
      setSelectedDraftId(nextDrafts[0]?.id ?? null);
      setCropPage(clampedStart);
      setAnswerKeyInput("");
      setKeyMessage(null);
      setStorageWarning(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Extraction failed.");
    } finally {
      // A request may have reserved quota even if its response was lost.
      if (consumedQuota || requestWasStarted) {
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

  const editSavedPaper = async (id: string) => {
    const record = await getPaper(id).catch(() => undefined);
    if (!record) {
      setError("That saved paper could not be loaded from this browser.");
      return;
    }
    const nextDrafts = draftsFromPaper(record.questions);
    setDrafts(nextDrafts);
    setSelectedDraftId(nextDrafts[0]?.id ?? null);
    setPaperTitle(record.title);
    setDurationMinutes(record.durationMinutes ?? 180);
    setMarkingCorrect(record.marking?.correct ?? 4);
    setMarkingIncorrect(record.marking?.incorrect ?? -1);
    setEditingPaperId(record.id);
    setAnswerKeyInput("");
    setKeyMessage(null);
    setStorageWarning(null);
    setError(null);
    setCropPage(1);
  };

  const deleteSavedPaper = async (id: string) => {
    try {
      await deletePaper(id);
      setSavedPapers((prev) => prev.filter((paper) => paper.id !== id));
      if (editingPaperId === id) setEditingPaperId(null);
      notify({ message: "Saved paper deleted.", tone: "success" });
    } catch {
      setError("Could not delete that saved paper from this browser.");
      notify({ message: "Could not delete that saved paper from this browser.", tone: "error" });
    }
  };

  const deleteDraft = (id: string) => {
    if (!drafts) return;
    const remaining = drafts
      .filter((draft) => draft.id !== id)
      .map((draft, index) => ({ ...draft, qNum: index + 1 }));
    setDrafts(remaining);
    if (!remaining.some((draft) => draft.id === selectedDraftId)) {
      setSelectedDraftId(remaining[0]?.id ?? null);
    }
  };

  const addDraft = () => {
    if (!drafts) return;
    const id = `draft-${crypto.randomUUID()}`;
    const blank: DraftQuestion = {
      id,
      qNum: drafts.length + 1,
      subject: "Physics",
      type: "mcq",
      chapter: "Custom PDF",
      difficulty: "medium",
      statementLatex: "",
      options: OPTION_IDS.map(() => ""),
      hasDiagram: false,
      diagramPage: null,
      answer: "",
      solution: "",
    };
    setDrafts([...drafts, blank]);
    setSelectedDraftId(id);
  };

  const attachDiagram = (dataUrl: string, target: "question" | "source" | OptionId = "question") => {
    if (!selectedDraft) return;
    if (target === "source") {
      updateDraft(selectedDraft.id, { sourceImage: dataUrl, imageStatementOnly: true });
      return;
    }
    if (target !== "question") {
      updateDraft(selectedDraft.id, {
        type: "mcq", optionImages: { ...selectedDraft.optionImages, [target]: dataUrl },
      });
      return;
    }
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
    const entryCount = Object.keys(answers).length;
    if (entryCount === 0) {
      setKeyMessage('No entries found. Use a format like "1:A, 2:C, 3:42".');
      return;
    }

    // Validate against each question's type; prompts are never touched.
    const byQuestion = new Map<number, string>();
    let rejected = 0;
    for (const draft of drafts ?? []) {
      const raw = answers[draft.qNum];
      if (raw === undefined) continue;
      const answer = normalizeAnswerKeyAnswer(raw, draft.type);
      if (answer === null) rejected += 1;
      else byQuestion.set(draft.qNum, answer);
    }

    if (byQuestion.size === 0) {
      setKeyMessage(
        "No valid entries for these questions. Check that MCQ keys are A–D and numerical keys are numbers.",
      );
      return;
    }

    setDrafts((prev) =>
      prev
        ? prev.map((draft) => {
            const answer = byQuestion.get(draft.qNum);
            return answer === undefined ? draft : { ...draft, answer };
          })
        : prev,
    );
    setKeyMessage(
      `Applied ${byQuestion.size} answer${byQuestion.size === 1 ? "" : "s"} by question number.${
        rejected ? ` Skipped ${rejected} invalid.` : ""
      }`,
    );
  };

  const launch = async () => {
    if (!drafts?.length) return;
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
      const fallbackName =
        file?.name ??
        (paperTitle.trim() ? `${paperTitle.trim()}.pdf` : "Custom Paper.pdf");
      const config = resolvePaperConfig(drafts, fallbackName, {
        ...(paperTitle.trim() ? { title: paperTitle } : {}),
        ...(durationMinutes > 0 ? { durationMinutes } : {}),
        marking: {
          correct: markingCorrect,
          incorrect: markingIncorrect,
          unattempted: 0,
        },
      });
      const paper = buildPaper(
        drafts,
        fallbackName,
        config,
        editingPaperId ?? undefined,
      );
      // Free tier: IndexedDB only. Pro additionally syncs to Supabase.
      await savePaperFromQuestions(paper, file?.name ?? fallbackName);
      const pointerStored = registerLocalPaper(paper);
      if (!pointerStored) {
        // IndexedDB has the paper; the tiny localStorage pointer was refused
        // (quota/private mode). Tell the user, then still launch.
        setStorageWarning(
          "Saved to this browser's IndexedDB, but the quick-access pointer could not be written (storage is full). The test will still open.",
        );
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }

      if (cloudSync) {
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
      <SiteHeader />
      <div className="border-b border-twilight-line bg-twilight-obsidian text-twilight-ink">
        <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-2 px-4 py-2">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold">
              Create a test from a PDF
            </h1>
            <p className="text-sm text-twilight-muted">
              Upload, extract, review, then start your test.
            </p>
          </div>

          <div className="ml-auto flex items-center gap-2 text-[11px]">
            <span className="hidden text-twilight-muted sm:inline">
              {planLabel}
            </span>
            <span
              className={`rounded-sm border px-2 py-1 font-mono text-[11px] ${
                tier === "pro_plus"
                  ? "border-twilight-gold/50 bg-twilight-gold/10 text-twilight-gold"
                  : "border-twilight-edge bg-twilight-surface"
              }`}
            >
              {quotaLabel}
            </span>
          </div>
        </div>
      </div>

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1400px] px-3 py-3">
        {error && (
          <p role="alert" className="mb-3 rounded-sm border border-state-not-answered/40 bg-state-not-answered/5 px-3 py-2 text-[12.5px] text-state-not-answered">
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
              Sign in to convert a PDF into a practice test and keep track of
              your plan's PDF import allowance.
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
          <>
            {storageWarning && (
              <p
                role="status"
                className="mb-3 rounded-sm border border-twilight-gold/40 bg-twilight-gold/5 px-3 py-2 text-[12px] text-twilight-body"
              >
                {storageWarning}
              </p>
            )}
            <ReviewStep
            paperId={editingPaperId}
            drafts={drafts}
            selectedDraft={selectedDraft}
            rangePages={rangePages.length ? rangePages : pages}
            pages={pages}
            cropPage={cropPage}
            onCropPageChange={setCropPage}
            onAttachDiagram={attachDiagram}
            onSelectDraft={setSelectedDraftId}
            onUpdateDraft={updateDraft}
            onAddDraft={addDraft}
            onDeleteDraft={deleteDraft}
            paperTitle={paperTitle}
            onPaperTitleChange={setPaperTitle}
            durationMinutes={durationMinutes}
            onDurationChange={setDurationMinutes}
            markingCorrect={markingCorrect}
            onMarkingCorrectChange={setMarkingCorrect}
            markingIncorrect={markingIncorrect}
            onMarkingIncorrectChange={setMarkingIncorrect}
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
              setStorageWarning(null);
              setEditingPaperId(null);
            }}
          />
          </>
        ) : (
          <>
          <section>
            <div className="space-y-3">
              <div className="rounded-sm border border-twilight-line bg-twilight-surface p-4 shadow-cbt">
                <h2 className="text-base font-semibold text-twilight-ink">
                  1 · Upload a PDF
                </h2>
                <p className="mt-1 text-sm text-twilight-muted">
                  Choose a question paper in PDF format, up to 15 MB.
                </p>
                <details className="mt-2 text-sm text-twilight-muted">
                  <summary className="cursor-pointer">How your PDF is processed</summary>
                  <p className="mt-1">Pages are rendered in your browser and uploaded as compressed images for extraction. Review the extracted questions before starting.</p>
                </details>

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
                <h2 className="text-base font-semibold text-twilight-ink">
                  2 · Choose pages &amp; extract
                </h2>
                <p className="mt-1 text-sm text-twilight-muted">
                  {import.meta.env.VITE_PDF_EXTRACTION_ENABLED !== "true" && "PDF extraction is temporarily unavailable while safeguards are being verified. "}
                  Scan up to {MAX_EXTRACT_PAGES} pages per extraction. Starting a scan uses one PDF parse, including if it fails. Daily limits also apply.
                </p>
                {pageCount > MAX_EXTRACT_PAGES && (
                  <p
                    role="status"
                    className="mt-1 text-[11.5px] font-medium text-twilight-gold"
                  >
                    This PDF has {pageCount} pages. One extraction scans up to{" "}
                    {MAX_EXTRACT_PAGES} pages ({rangeStart}–{clampedEnd} now), so scan
                    the rest in ranges.
                  </p>
                )}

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

          </section>

          <section className="mt-3 rounded-sm border border-twilight-line bg-twilight-surface p-4 shadow-cbt">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[12.5px] font-bold uppercase tracking-wide text-twilight-gold">
                Saved Custom Papers
              </h2>
              <span className="text-[11px] text-twilight-muted">
                {savedPapers.length} saved
              </span>
            </div>
            {savedPapersLoading ? (
              <div role="status" aria-live="polite" aria-busy="true" className="mt-2">
                <span className="sr-only">Loading saved papers…</span>
                <div aria-hidden="true" className="space-y-2">
                  <Skeleton className="h-5 w-1/2 max-w-xs" />
                  <Skeleton className="h-5 w-2/3 max-w-sm" />
                </div>
              </div>
            ) : savedPapers.length === 0 ? (
              <p className="mt-1 text-[11.5px] text-twilight-muted">
                No saved custom papers yet. Extract a PDF and launch it once to
                keep it here.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-twilight-line">
                {savedPapers.map((paper) => (
                  <li
                    key={paper.id}
                    className="flex flex-wrap items-center gap-2 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-medium text-twilight-ink">
                        {paper.title}
                      </p>
                      <p className="text-[10.5px] text-twilight-faint">
                        {paper.questionCount} question
                        {paper.questionCount === 1 ? "" : "s"} · saved{" "}
                        {new Date(paper.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="ml-auto flex gap-1.5">
                      <button
                        type="button"
                        aria-label={`Open ${paper.title}`}
                        onClick={() => navigate(`/test/${paper.id}?fresh=1`)}
                        className="cbt-btn-secondary px-2.5 py-1 text-[11.5px]"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        aria-label={`Edit ${paper.title}`}
                        onClick={() => void editSavedPaper(paper.id)}
                        className="cbt-btn-secondary px-2.5 py-1 text-[11.5px]"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${paper.title}`}
                        onClick={() => void deleteSavedPaper(paper.id)}
                        className="rounded-sm border border-twilight-edge px-2.5 py-1 text-[11.5px] font-medium text-state-not-answered hover:border-state-not-answered/50"
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          </>
        )}
      </main>
    </div>
  );
}

interface ReviewStepProps {
  paperId: string | null;
  drafts: DraftQuestion[];
  selectedDraft: DraftQuestion | null;
  rangePages: RenderedPage[];
  pages: RenderedPage[];
  cropPage: number;
  onCropPageChange: (page: number) => void;
  onAttachDiagram: (dataUrl: string, target?: "question" | "source" | OptionId) => void;
  onSelectDraft: (id: string) => void;
  onUpdateDraft: (id: string, patch: Partial<DraftQuestion>) => void;
  onAddDraft: () => void;
  onDeleteDraft: (id: string) => void;
  paperTitle: string;
  onPaperTitleChange: (value: string) => void;
  durationMinutes: number;
  onDurationChange: (value: number) => void;
  markingCorrect: number;
  onMarkingCorrectChange: (value: number) => void;
  markingIncorrect: number;
  onMarkingIncorrectChange: (value: number) => void;
  answerKeyInput: string;
  onAnswerKeyInput: (value: string) => void;
  onApplyAnswerKey: () => void;
  keyMessage: string | null;
  launching: boolean;
  onLaunch: () => void;
  onStartOver: () => void;
}

function ReviewStep({
  paperId,
  drafts,
  selectedDraft,
  rangePages,
  pages,
  cropPage,
  onCropPageChange,
  onAttachDiagram,
  onSelectDraft,
  onUpdateDraft,
  onAddDraft,
  onDeleteDraft,
  paperTitle,
  onPaperTitleChange,
  durationMinutes,
  onDurationChange,
  markingCorrect,
  onMarkingCorrectChange,
  markingIncorrect,
  onMarkingIncorrectChange,
  answerKeyInput,
  onAnswerKeyInput,
  onApplyAnswerKey,
  keyMessage,
  launching,
  onLaunch,
  onStartOver,
}: ReviewStepProps) {
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [cropTarget, setCropTarget] = useState<"question" | "source" | OptionId>("question");
  const answered = drafts.filter((draft) => draft.answer.trim() !== "").length;
  const warnings = reviewWarnings(drafts);
  const flaggedNumbers = flaggedQuestionNumbers(warnings);
  const visibleDrafts = onlyFlagged
    ? drafts.filter((draft) => flaggedNumbers.includes(draft.qNum))
    : drafts;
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
        <span
          className={`text-[11px] font-medium ${
            warnings.length ? "text-state-not-answered" : "text-twilight-muted"
          }`}
        >
          {warnings.length
            ? `${flaggedNumbers.length} flagged question${flaggedNumbers.length === 1 ? "" : "s"} · ${warnings.length} warning${warnings.length === 1 ? "" : "s"}`
            : "No warnings"}
        </span>
        <button
          type="button"
          onClick={() => setOnlyFlagged((value) => !value)}
          disabled={flaggedNumbers.length === 0}
          aria-pressed={onlyFlagged}
          className={`rounded-sm border px-2 py-0.5 text-[11px] font-medium disabled:opacity-40 ${
            onlyFlagged
              ? "border-twilight-gold bg-twilight-gold/10 text-twilight-gold"
              : "border-twilight-edge text-twilight-body hover:border-twilight-gold/60"
          }`}
        >
          Only flagged
        </button>
        <button
          type="button"
          onClick={onStartOver}
          className="ml-auto text-[11.5px] font-medium text-twilight-gold hover:underline"
        >
          Start over
        </button>

        <div className="mt-1 flex w-full flex-wrap items-end gap-2 border-t border-twilight-line pt-2">
          <label className="text-[11px] font-medium text-twilight-body">
            Title
            <input
              value={paperTitle}
              onChange={(event) => onPaperTitleChange(event.target.value)}
              aria-label="Paper title"
              className="ml-1.5 w-56 rounded-sm border border-twilight-edge px-2 py-1 text-[12px] focus:border-twilight-gold focus:outline-none"
            />
          </label>
          <label className="text-[11px] font-medium text-twilight-body">
            Duration (min)
            <input
              type="number"
              min={30}
              max={180}
              value={durationMinutes}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (Number.isFinite(value)) onDurationChange(value);
              }}
              aria-label="Duration in minutes"
              className="ml-1.5 w-20 rounded-sm border border-twilight-edge px-2 py-1 text-[12px] focus:border-twilight-gold focus:outline-none"
            />
          </label>
          <label className="text-[11px] font-medium text-twilight-body">
            +Correct
            <input
              type="number"
              value={markingCorrect}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (Number.isFinite(value)) onMarkingCorrectChange(value);
              }}
              aria-label="Marks for a correct answer"
              className="ml-1.5 w-16 rounded-sm border border-twilight-edge px-2 py-1 text-[12px] focus:border-twilight-gold focus:outline-none"
            />
          </label>
          <label className="text-[11px] font-medium text-twilight-body">
            −Incorrect
            <input
              type="number"
              value={markingIncorrect}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (Number.isFinite(value)) onMarkingIncorrectChange(value);
              }}
              aria-label="Marks for an incorrect answer"
              className="ml-1.5 w-16 rounded-sm border border-twilight-edge px-2 py-1 text-[12px] focus:border-twilight-gold focus:outline-none"
            />
          </label>
          <span className="text-[10.5px] text-twilight-faint">
            Auto duration: {estimateDurationMinutes(drafts.length)} min
          </span>
        </div>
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
              <label className="mb-2 block text-[11px] text-twilight-muted">
                Attach crop to{" "}
                <select value={cropTarget}
                  onChange={(event) => setCropTarget(event.target.value as typeof cropTarget)}
                  className="ml-1 rounded border border-twilight-line bg-twilight-sunken p-1">
                  <option value="question">Question figure or table</option>
                  <option value="source">Complete source question</option>
                  {OPTION_IDS.map((id) => <option key={id} value={id}>Option {id}</option>)}
                </select>
              </label>
              <DiagramCropper
                page={cropPageData}
                targetLabel={selectedDraft ? `Q${selectedDraft.qNum} · ${cropTarget}` : "the selected question"}
                onAttach={(url) => onAttachDiagram(url, cropTarget)}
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
          {visibleDrafts.map((draft) => (
            <DraftEditor
              key={draft.id}
              paperId={paperId}
              draft={draft}
              selected={draft.id === selectedDraft?.id}
              warnings={warnings.filter(
                (warning) => warning.questionNumber === draft.qNum,
              )}
              onSelect={() => {
                onSelectDraft(draft.id);
                const sourcePage = draft.visualRegions?.[0]?.page ?? draft.sourceRegions?.[0]?.page ?? draft.diagramPage;
                if (sourcePage && pageOptions.includes(sourcePage)) onCropPageChange(sourcePage);
              }}
              onChange={(patch) => onUpdateDraft(draft.id, patch)}
              onDelete={() => onDeleteDraft(draft.id)}
            />
          ))}
          <button
            type="button"
            onClick={onAddDraft}
            className="w-full rounded-sm border border-dashed border-twilight-edge px-3 py-2 text-[12px] font-medium text-twilight-body hover:border-twilight-gold/60 hover:text-twilight-gold"
          >
            Add question
          </button>
          {onlyFlagged && visibleDrafts.length === 0 && (
            <p className="rounded-sm border border-twilight-line bg-twilight-surface px-3 py-2 text-[12px] text-twilight-muted">
              No flagged questions.
            </p>
          )}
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
