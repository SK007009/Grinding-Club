import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { PaywallProvider } from "./components/paywall/PaywallProvider";
import { AuthProvider } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <PaywallProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </PaywallProvider>
    </ThemeProvider>
  </StrictMode>,
);
