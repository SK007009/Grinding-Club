import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from "react-router-dom";
import LandingPage from "./routes/LandingPage";
import PyqBank from "./routes/PyqBank";
import Dashboard from "./routes/Dashboard";
import Analytics from "./routes/Analytics";
import TestRunner from "./routes/TestRunner";
import AnalysisDashboard from "./routes/AnalysisDashboard";
import MistakesHub from "./routes/MistakesHub";
import ReattemptMode from "./routes/ReattemptMode";
import UploadPdf from "./routes/UploadPdf";
import PricingPage from "./routes/PricingPage";
import AboutPage from "./routes/legal/AboutPage";
import ContactPage from "./routes/legal/ContactPage";
import TermsPage from "./routes/legal/TermsPage";
import PrivacyPage from "./routes/legal/PrivacyPage";
import RefundPolicyPage from "./routes/legal/RefundPolicyPage";
import ShippingPolicyPage from "./routes/legal/ShippingPolicyPage";
import { SiteFooter } from "./components/layout/SiteFooter";
import { latestAttemptForTest } from "./lib/attempts";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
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
      <AppFooter />
    </BrowserRouter>
  );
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
