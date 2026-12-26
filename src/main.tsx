import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { PaywallProvider } from "./components/paywall/PaywallProvider";
import { ToastProvider } from "./components/feedback/ToastProvider";
import { AuthProvider } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <PaywallProvider>
            <App />
          </PaywallProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  </StrictMode>,
);
