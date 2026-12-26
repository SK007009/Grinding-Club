import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from "react-router-dom";
import {
  Component,
  lazy,
  Suspense,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import LandingPage from "./routes/LandingPage";
import { SiteFooter } from "./components/layout/SiteFooter";
import { ScrollManager } from "./components/layout/ScrollManager";
import { PageSkeleton } from "./components/feedback/Skeleton";
import { latestAttemptForTest } from "./lib/attempts";
import { getAccountScope, subscribeAccountScope } from "./lib/accountScope";

const PyqBank = lazy(() => import("./routes/PyqBank"));
const Dashboard = lazy(() => import("./routes/Dashboard"));
const Analytics = lazy(() => import("./routes/Analytics"));
const TestRunner = lazy(() => import("./routes/TestRunner"));
const AnalysisDashboard = lazy(() => import("./routes/AnalysisDashboard"));
const MistakesHub = lazy(() => import("./routes/MistakesHub"));
const ReattemptMode = lazy(() => import("./routes/ReattemptMode"));
const UploadPdf = lazy(() => import("./routes/UploadPdf"));
const PricingPage = lazy(() => import("./routes/PricingPage"));
const AboutPage = lazy(() => import("./routes/legal/AboutPage"));
const ContactPage = lazy(() => import("./routes/legal/ContactPage"));
const TermsPage = lazy(() => import("./routes/legal/TermsPage"));
const PrivacyPage = lazy(() => import("./routes/legal/PrivacyPage"));
const RefundPolicyPage = lazy(() => import("./routes/legal/RefundPolicyPage"));
const ShippingPolicyPage = lazy(() => import("./routes/legal/ShippingPolicyPage"));

export default function App() {
  return (
    <BrowserRouter>
      <ScrollManager />
      <RouteContent />
      <AppFooter />
    </BrowserRouter>
  );
}

function RouteContent() {
  const { pathname } = useLocation();
  // Remount every page when the signed-in account changes, so no screen keeps
  // the previous account's attempt, mistake or paper state in memory.
  const scope = useSyncExternalStore(
    subscribeAccountScope,
    getAccountScope,
    getAccountScope,
  );
  return (
    <RouteErrorBoundary pathname={pathname}>
      <Suspense fallback={<PageSkeleton />}>
      <Routes key={scope ?? "guest"}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/pyqs" element={<PyqBank />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/test/:testId" element={<TestRunner />} />
        <Route path="/analysis/:attemptId" element={<AnalysisDashboard />} />
        <Route
          path="/analysis/:attemptId/reattempt"
          element={<ReattemptMode />}
        />
        {/* Legacy bookmarks: resolve to the newest attempt for that paper. */}
        <Route path="/test/:testId/analysis" element={<LegacyAnalysis />} />
        <Route path="/upload-pdf" element={<UploadPdf />} />
        <Route path="/mistakes" element={<MistakesHub />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/refund-policy" element={<RefundPolicyPage />} />
        <Route path="/shipping-policy" element={<ShippingPolicyPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
}

class RouteErrorBoundary extends Component<{ pathname: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(previous: Readonly<{ pathname: string; children: ReactNode }>) {
    if (this.state.failed && previous.pathname !== this.props.pathname) this.setState({ failed: false });
  }
  render() {
    if (this.state.failed) return <main className="min-h-[40vh] bg-twilight-bg p-8 text-twilight-ink"><h1 className="text-xl font-semibold">This page could not be loaded</h1><p className="mt-2">Check your connection and try again.</p><button type="button" className="cbt-btn-primary mt-4" onClick={() => window.location.reload()}>Reload page</button></main>;
    return this.props.children;
  }
}

/**
 * The persistent footer belongs to every reading page, but the active CBT
 * runner must stay distraction-free. `/test/*` and the reattempt runner both
 * render the full-screen `.nta-exam-scope` surface, so skip the footer there.
 */
function AppFooter() {
  const { pathname } = useLocation();
  const insideExam =
    pathname.startsWith("/test/") || pathname.endsWith("/reattempt");
  if (insideExam) return null;
  return <SiteFooter />;
}

function LegacyAnalysis() {
  const { testId } = useParams<{ testId: string }>();
  const latest = latestAttemptForTest(testId);
  return (
    <Navigate
      to={latest ? `/analysis/${latest.attemptId}` : `/test/${testId ?? "sample"}`}
      replace
    />
  );
}

function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-twilight-bg p-6">
      <div className="glass-card w-full max-w-md p-8 text-center">
        <p className="font-mono text-3xl font-light text-twilight-gold">404</p>
        <h1 className="mt-3 text-[15px] font-medium text-twilight-ink">
          Page not found
        </h1>
        <p className="mt-2 text-[12px] leading-6 text-twilight-muted">
          The exam runner lives at{" "}
          <code className="font-mono text-twilight-gold">/test/:testId</code>.
        </p>
        <Link to="/" className="cbt-btn-primary mt-6 inline-flex">
          Back to home
        </Link>
      </div>
    </div>
  );
}
