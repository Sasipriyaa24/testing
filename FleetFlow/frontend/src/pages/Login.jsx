import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  Truck,
} from "lucide-react";

import "../Auth.css";
import truckImage from "../assets/login-truck-reference.png";
import { setAuthSession } from "../services/api";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

function Login() {
  const navigate = useNavigate();

  const [showPassword, setShowPassword] =
    useState(false);

  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });
  const [errors, setErrors] = useState({});
  const [mfaChallenge, setMfaChallenge] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaEnrollment, setMfaEnrollment] = useState(false);
  const [mfaSecret, setMfaSecret] = useState("");

  const [loading, setLoading] =
    useState(false);

  const [serverError, setServerError] =
    useState("");
  const googleButtonRef = useRef(null);
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

  const goToDashboard = (loggedInUser) => {
    const destination = loggedInUser.role === "SUPER_ADMIN"
      ? "/super-admin"
      : loggedInUser.role === "FLEET_MANAGER"
        ? "/fleet-manager"
        : loggedInUser.role === "TRIP_MANAGER"
          ? "/trip-manager"
          : loggedInUser.role === "DRIVER"
            ? "/driver"
            : loggedInUser.role === "MAINTENANCE_MANAGER"
              ? "/maintenance"
              : loggedInUser.role === "FINANCE_MANAGER"
                ? "/finance-manager"
                : "/dashboard";
    navigate(destination, { replace: true });
  };

  const handleGoogleLogin = async (credential) => {
    try {
      setLoading(true);
      setServerError("");

      const response = await fetch(
        `${API_URL}/api/auth/google`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({ credential }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to sign in with Google.");
      }
      if (data.requiresMfa || data.requiresMfaEnrollment) {
        setMfaChallenge(data.challengeToken);
        setMfaEnrollment(Boolean(data.requiresMfaEnrollment));
        setServerError("");
        return;
      }

      if (!data.user || !data.token) {
        throw new Error(
          "Google login succeeded, but the authentication session was not returned."
        );
      }

      const loggedInUser = {
        ...data.user,
        role: data.user.role
          ? (data.user.role.toString().trim().toUpperCase() === "DISPATCHER"
            ? "TRIP_MANAGER"
            : data.user.role.toString().trim().toUpperCase())
          : "CUSTOMER",
      };

      setAuthSession(loggedInUser, data.token);
      goToDashboard(loggedInUser);
    } catch (error) {
      console.error("Google login error:", error);
      setServerError(
        error.message || "Unable to sign in with Google. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };
useEffect(() => {
  if (!googleClientId || !googleButtonRef.current) {
    return undefined;
  }

  let cancelled = false;

  const initializeGoogle = () => {
    if (
      cancelled ||
      !window.google?.accounts?.id ||
      !googleButtonRef.current
    ) {
      return;
    }

    window.google.accounts.id.initialize({
      client_id: googleClientId,
      callback: (response) => {
        if (response?.credential) {
          handleGoogleLogin(response.credential);
        }
      },
    });

    googleButtonRef.current.innerHTML = "";

    window.google.accounts.id.renderButton(
      googleButtonRef.current,
      {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "signin_with",
        shape: "rectangular",
        width: 350,
      }
    );
  };

  /*
   * Google Identity Services is already loaded.
   */
  if (window.google?.accounts?.id) {
    initializeGoogle();

    return () => {
      cancelled = true;
    };
  }

  /*
   * Check whether the Google script was already
   * added to the page by another component/render.
   */
  const existingScript = document.querySelector(
    'script[src="https://accounts.google.com/gsi/client"]'
  );

  if (existingScript) {
    existingScript.addEventListener(
      "load",
      initializeGoogle
    );

    return () => {
      cancelled = true;

      existingScript.removeEventListener(
        "load",
        initializeGoogle
      );
    };
  }

  /*
   * Google script does not exist yet,
   * so create it.
   */
  const script = document.createElement("script");

  script.src =
    "https://accounts.google.com/gsi/client";

  script.async = true;
  script.defer = true;

  script.onload = initializeGoogle;

  document.head.appendChild(script);

  return () => {
    cancelled = true;
    script.onload = null;
  };
}, [googleClientId]);

  const validateForm = () => {
    const newErrors = {};

    const emailRegex =
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!formData.email.trim()) {
      newErrors.email =
        "Email address is required.";
    } else if (
      !emailRegex.test(
        formData.email.trim()
      )
    ) {
      newErrors.email =
        "Enter a valid email address.";
    }

    if (!formData.password) {
      newErrors.password =
        "Password is required.";
    }

    return newErrors;
  };
  const handleChange = (event) => {
    const { name, value } =
      event.target;

    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));

    setErrors((previous) => ({
      ...previous,
      [name]: "",
    }));

    setServerError("");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const validationErrors =
      validateForm();

    if (
      Object.keys(validationErrors)
        .length > 0
    ) {
      setErrors(validationErrors);
      return;
    }

    try {
      setLoading(true);
      setServerError("");

      const response = await fetch(
        `${API_URL}/api/auth/login`,
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          credentials: "include",

          body: JSON.stringify({
            email: formData.email
              .trim()
              .toLowerCase(),

            password:
              formData.password,
          }),
        }
      );

      const data =
        await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Invalid email or password.");
      }
      if (data.requiresMfa || data.requiresMfaEnrollment) {
        setMfaChallenge(data.challengeToken);
        setMfaEnrollment(Boolean(data.requiresMfaEnrollment));
        setServerError("");
        return;
      }

      if (!data.user) {
        throw new Error(
          "Login successful, but user information was not returned by the server."
        );
      }
      const loggedInUser = {
        ...data.user,

        role: data.user.role
          ? (data.user.role.toString().trim().toUpperCase() === "DISPATCHER" ? "TRIP_MANAGER" : data.user.role.toString().trim().toUpperCase())
          : "CUSTOMER",
      };

      if (!data.token) {
        throw new Error("Login successful, but the authentication token was not returned by the server.");
      }
      setAuthSession(loggedInUser, data.token);
      goToDashboard(loggedInUser);
    } catch (error) {
      console.error(
        "Login error:",
        error
      );

      setServerError(
        error.message ||
          "Unable to login. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };
  const handleMfaSubmit = async (event) => {
    event.preventDefault();
    try {
      setLoading(true); setServerError("");
      const response = await fetch(`${API_URL}/api/auth/mfa/verify-login`, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ challengeToken: mfaChallenge, code: mfaCode.trim() }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "MFA verification failed.");
      if (!data.user || !data.token) throw new Error("Authentication response was incomplete.");
      const loggedInUser = { ...data.user, role: data.user.role?.toUpperCase() === "DISPATCHER" ? "TRIP_MANAGER" : (data.user.role || "CUSTOMER").toUpperCase() };
      setAuthSession(loggedInUser, data.token); goToDashboard(loggedInUser);
    } catch (error) { setServerError(error.message || "MFA verification failed."); }
    finally { setLoading(false); }
  };

  const startMfaEnrollment = async () => {
    try {
      setLoading(true); setServerError("");
      const response = await fetch(`${API_URL}/api/auth/mfa/enroll-login`, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ challengeToken: mfaChallenge }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to start MFA enrollment.");
      setMfaSecret(data.secret || "");
    } catch (error) { setServerError(error.message || "Unable to start MFA enrollment."); }
    finally { setLoading(false); }
  };
  const confirmMfaEnrollment = async (event) => {
    event.preventDefault();
    try {
      setLoading(true); setServerError("");
      const response = await fetch(`${API_URL}/api/auth/mfa/confirm-login`, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ challengeToken: mfaChallenge, code: mfaCode.trim() }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to enable MFA.");
      const loggedInUser = { ...data.user, role: data.user.role?.toUpperCase() === "DISPATCHER" ? "TRIP_MANAGER" : (data.user.role || "CUSTOMER").toUpperCase() };
      setAuthSession(loggedInUser, data.token);
      if (data.recoveryCodes?.length) window.alert(`Save these one-time recovery codes securely:\n\n${data.recoveryCodes.join("\n")}`);
      goToDashboard(loggedInUser);
    } catch (error) { setServerError(error.message || "Unable to enable MFA."); }
    finally { setLoading(false); }
  };

  return (
    <div className="auth-page">

      <div className="auth-background"></div>

      <div className="auth-wrapper">

        {/* BACK HOME - retained for functionality; visually hidden in the reference layout */}
        <button
          type="button"
          className="back-home-btn"
          onClick={() => navigate("/")}
        >
          <ArrowLeft size={18} />
          Back to Home
        </button>

        <div className="auth-layout auth-layout-login">

          {/* LEFT MARKETING PANEL */}
          <section className="auth-marketing-panel login-marketing-panel">
            <div className="marketing-brand">
              <div className="auth-logo-icon">
                <Truck size={20} />
              </div>
              <span>
                Fleet<span>Flow</span>
              </span>
            </div>

            <div className="marketing-copy">
              <h1>
                Smarter Fleet
                <br />
                Management
              </h1>
            </div>

            <div className="marketing-road-scene" aria-hidden="true">
              <img
                className="auth-truck-image login-truck-image"
                src={truckImage}
                alt="FleetFlow delivery trucks"
              />
            </div>
          </section>

          {/* LOGIN CARD */}
          <div className="auth-card auth-card-login">

            {/* BRAND */}
            <div className="auth-brand">
              <div className="auth-logo-icon">
                <Truck size={23} />
              </div>

              <span>
                Fleet
                <span>Flow</span>
              </span>
            </div>

            {/* EXISTING HEADING RETAINED; CSS hides it to match the reference UI */}
            <div className="auth-heading">
              <div className="auth-heading-icon">
                <ShieldCheck size={25} />
              </div>

              <h1>
                Welcome Back
              </h1>

              <p>
                Sign in to access your fleet
                management workspace.
              </p>
            </div>

            {/* SERVER ERROR */}
            {serverError && (
              <div
                className="auth-server-error"
                role="alert"
              >
                {serverError}
              </div>
            )}

            {/* FORM */}
            <form
              className="auth-form"
              onSubmit={mfaChallenge ? (mfaEnrollment ? confirmMfaEnrollment : handleMfaSubmit) : handleSubmit}
              noValidate
            >
              {mfaChallenge ? (
                <div className="auth-field">
                  {mfaEnrollment ? <>
                    <p>Secure this privileged account with Google Authenticator. Start setup, add the key in the app, then confirm the six-digit code.</p>
                    {!mfaSecret && <button type="button" className="auth-submit-btn" onClick={startMfaEnrollment} disabled={loading}>Set up Google Authenticator</button>}
                    {mfaSecret && <><p>In Google Authenticator choose “Enter a setup key”. Use account name FleetFlow and this secret:</p><code style={{wordBreak:"break-all"}}>{mfaSecret}</code><label htmlFor="mfa-code">Authenticator code</label><div className="auth-input"><ShieldCheck size={18}/><input id="mfa-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" value={mfaCode} onChange={(e)=>setMfaCode(e.target.value)} required /></div></>}
                  </> : <><p>Enter the six-digit code from Google Authenticator to finish administrator sign-in.</p><label htmlFor="mfa-code">Authenticator code or recovery code</label><div className="auth-input"><ShieldCheck size={18} /><input id="mfa-code" inputMode="numeric" autoComplete="one-time-code" maxLength={10} placeholder="Authenticator code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} required /></div></>}
                  <button type="button" className="forgot-password-link" onClick={() => { setMfaChallenge(""); setMfaCode(""); setMfaSecret(""); setMfaEnrollment(false); setServerError(""); }}>Back to sign in</button>
                </div>
              ) : <>

              {/* EMAIL */}
              <div className="auth-field">
                <label htmlFor="email">
                  Email Address
                </label>

                <div
                  className={`auth-input ${
                    errors.email
                      ? "input-error"
                      : ""
                  }`}
                >
                  <Mail size={18} />

                  <input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder="Enter your email"
                    value={formData.email}
                    onChange={handleChange}
                  />
                </div>

                {errors.email && (
                  <span className="field-error">
                    {errors.email}
                  </span>
                )}
              </div>

              {/* PASSWORD */}
              <div className="auth-field">
                <label htmlFor="password">
                  Password
                </label>

                <div
                  className={`auth-input ${
                    errors.password
                      ? "input-error"
                      : ""
                  }`}
                >
                  <Lock size={18} />

                  <input
                    id="password"
                    name="password"
                    type={
                      showPassword
                        ? "text"
                        : "password"
                    }
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={formData.password}
                    onChange={handleChange}
                  />

                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() =>
                      setShowPassword(
                        !showPassword
                      )
                    }
                    aria-label={
                      showPassword
                        ? "Hide password"
                        : "Show password"
                    }
                  >
                    {showPassword ? (
                      <EyeOff size={18} />
                    ) : (
                      <Eye size={18} />
                    )}
                  </button>
                </div>

                {errors.password && (
                  <span className="field-error">
                    {errors.password}
                  </span>
                )}
              </div>

              <Link to="/forgot-password" className="forgot-password-link">Forgot password?</Link>
              </>}

              <button
                type="submit"
                className="auth-submit-btn"
                disabled={loading || (mfaChallenge && mfaEnrollment && !mfaSecret)}
              >
                {loading ? "Verifying..." : (mfaChallenge ? (mfaEnrollment ? "Enable MFA and Sign In" : "Verify Code") : "Sign In" )}
              </button>
            </form>

            <div className="google-login-section">
              <div className="auth-divider">
                <span></span>
                <p>OR</p>
                <span></span>
              </div>

              {googleClientId ? (
                <div
                  ref={googleButtonRef}
                  className="google-login-button"
                  aria-label="Continue with Google"
                />
              ) : (
                <div className="google-config-notice">
                  Google sign-in is not configured yet. Add
                  <strong> VITE_GOOGLE_CLIENT_ID </strong>
                  to the frontend environment file.
                </div>
              )}
            </div>

            <div className="auth-divider auth-security-divider">
              <span></span>
              <p>
                Secure Fleet Management Access
              </p>
              <span></span>
            </div>

            <p className="auth-switch">
              New to FleetFlow?
              <Link to="/signup">
                Create an account
              </Link>
            </p>

          </div>

        </div>

      </div>

    </div>
  );
}
export default Login;