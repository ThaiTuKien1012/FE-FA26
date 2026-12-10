import { OtpInput, PasswordRequirements } from './AuthFlowFields';
import { AuthFlowLayout, AuthFlowFeedback } from './AuthFlowLayout';
import { authCopy } from '../authMessages';
import { useAuthFields } from './AuthFormFeedback';
import React, { useState, useEffect, useCallback } from 'react';
import { KeyRound, Mail, Lock, Eye, EyeOff, CheckCircle2, ArrowLeft, ShieldCheck, RotateCw } from 'lucide-react';
import { authService } from '../../../services/authService';

interface ActivateViewProps {
  onNavigateLogin: () => void;
  onNavigateHome: () => void;
}

export const ActivateView: React.FC<ActivateViewProps> = ({ onNavigateLogin, onNavigateHome }) => {
  // Support auto-fill if user clicks link with query params (?email=...&otp=...)
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Multi-step flow: 1 = Verify Invite & OTP, 2 = Set Password, 3 = Activated Success
  const fields = useAuthFields();
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);


  // Check URL query parameters on initial render
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlEmail = params.get('email');
      const urlOtp = params.get('otp') || params.get('code');
      if ((params.has('email') || params.has('otp') || params.has('code'))
        && (!urlEmail || !/^[^\s@]+@[^\s@]+$/.test(urlEmail) || !urlOtp || !/^\d{6}$/.test(urlOtp))) {
        setErrorMessage(authCopy.invalidLink);
      }
      if (urlEmail) setEmail(urlEmail);
      if (urlOtp) setOtp(urlOtp.replace(/\D/g, '').slice(0, 6));
    }
  }, []);

  // Countdown timer for OTP resend
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // Password rules validation (Backend requirement: >= 12 chars, upper, lower, digit)
  const hasMinLength = password.length >= 12;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const isPasswordValid = hasMinLength && hasUpper && hasLower && hasNumber;
  const isMatch = password && confirmPassword && password === confirmPassword;

  // Handle Step 1: Check Invite & OTP
  const handleProceedToPassword = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessNotice(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      fields.setError('act-email', authCopy.email);
      return;
    }

    if (!otp.trim() || otp.trim().length !== 6) {
      fields.setError('act-otp', authCopy.otpFormat);
      return;
    }

    setStep(2);
  };

  // Handle Resend OTP
  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isLoading) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      fields.setError('act-email', !cleanEmail ? authCopy.required : authCopy.email);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await authService.resendOtp(cleanEmail, 'ADMIN_INVITE');
      if (res.success) {
        setSuccessNotice('A new activation code has been sent to your email.');
        setResendCooldown(60);
      } else {
        setErrorMessage(res.message);
      }
    } catch {
      setErrorMessage('Unable to resend the activation code. Please try again later.');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle Step 2: Final Activation Submission
  const handleActivateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessNotice(null);

    if (!isPasswordValid) {
      fields.setError('act-password', 'Use at least 12 characters, including uppercase, lowercase and a digit.');
      return;
    }

    if (!isMatch) {
      fields.setError('act-confirm', authCopy.passwordMismatch);
      return;
    }

    setIsLoading(true);
    try {
      const response = await authService.activateAccount({
        email: email.trim().toLowerCase(),
        otp: otp.trim(),
        password
      });

      if (response.success) {
        setStep(3);
        setTimeout(() => {
          onNavigateLogin();
        }, 2200);
      } else {
        setErrorMessage(response.message || 'Unable to activate your account. Please try again.');
      }
    } catch {
      setErrorMessage('Unable to connect. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const dismissFeedback = useCallback(() => { setErrorMessage(null); setSuccessNotice(null); }, []);
  return <AuthFlowLayout busy={isLoading} title={step===1?'Activate your account':step===2?'Set your password':'Account activated'} subtitle={step===1?'Enter your invitation email and verification code.':step===2?'Choose a password to activate your account.':'Sign in to continue.'} steps={['Invitation details','Set password']} completedThrough={step === 3 ? 2 : 0} step={step} onNavigateLogin={onNavigateLogin} onNavigateHome={onNavigateHome}>
<AuthFlowFeedback errorTitle="Activation unavailable" error={errorMessage} success={successNotice} onDismiss={dismissFeedback}/>
              {/* STEP 1: Verify Email & OTP */}
              {step === 1 && (
                <form {...fields.form} onSubmit={handleProceedToPassword} className="space-y-3">


                  {/* Email Input */}
                  <div>
                    <label className="block text-xs font-semibold text-[#191C1B] mb-1.5" htmlFor="act-email">
                      Invitation email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        id="act-email" {...fields.input('act-email')}
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@company.com"
                        className="w-full h-11 pl-10 pr-3.5 text-sm bg-[#EEF5FD] text-[#191C1B] placeholder-[#89938F] rounded-xl border border-[#D5E2F1] focus:border-[#1E3A2F] focus:ring-2 focus:ring-[#1E3A2F]/15 outline-hidden transition-all font-medium login-input"
                      />
                    </div>
                    {fields.message('act-email')}
                  </div>

                  {/* OTP Input */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-[#191C1B]" htmlFor="act-otp">
                        Activation code
                      </label>
                      <button
                        type="button"
                        onClick={handleResendOtp}
                        disabled={resendCooldown > 0 || isLoading}
                        className="text-[11px] font-semibold text-[#1E3A2F] hover:underline disabled:text-slate-400 disabled:no-underline transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <RotateCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
                        {resendCooldown > 0 ? `Resend in (${resendCooldown}s)` : 'Resend code'}
                      </button>
                    </div>
                    <div className="relative">

                      <OtpInput id="act-otp" {...fields.input('act-otp')}
                        type="text"
                        maxLength={6}
                        required pattern="[0-9]{6}"
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                        placeholder="••••••"
                        className="w-full h-11 pl-10 pr-3.5 text-base font-mono tracking-[0.35em] text-center bg-[#EEF5FD] text-[#191C1B] placeholder-[#89938F] rounded-xl border border-[#D5E2F1] focus:border-[#1E3A2F] focus:ring-2 focus:ring-[#1E3A2F]/15 outline-hidden transition-all font-bold login-input"
                      />
                    </div>
                    {fields.message('act-otp')}
                  </div>

                  {/* Continue Button */}
                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full h-11 rounded-xl bg-[#1E3A2F] hover:bg-[#294D3F] active:scale-[0.99] text-white font-semibold text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 login-button login-primary"
                    >
                      <span>Continue</span>

                    </button>
                  </div>

                </form>
              )}

              {/* STEP 2: Set New Password */}
              {step === 2 && (
                <form {...fields.form} onSubmit={handleActivateSubmit} className="space-y-3">
                  <p className="auth-flow-email">{email}</p>

                  {/* Password Input */}
                  <div>
                    <label className="block text-xs font-semibold text-[#191C1B] mb-1.5" htmlFor="act-password">
                      New password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        id="act-password" {...fields.input('act-password')}
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 12 characters"
                        className="w-full h-11 pl-10 pr-12 text-sm bg-[#EEF5FD] text-[#191C1B] placeholder-[#89938F] rounded-xl border border-[#D5E2F1] focus:border-[#1E3A2F] focus:ring-2 focus:ring-[#1E3A2F]/15 outline-hidden transition-all font-medium login-input"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#6D7974] hover:text-[#191C1B] transition-colors cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {fields.message('act-password')}

                    {/* Requirements Matrix */}
                    <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px]">
                      <span className={`flex items-center gap-1.5 ${hasMinLength ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${hasMinLength ? 'bg-emerald-600' : 'bg-slate-300'}`} />
                        At least 12 characters
                      </span>
                      <span className={`flex items-center gap-1.5 ${hasUpper ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${hasUpper ? 'bg-emerald-600' : 'bg-slate-300'}`} />
                        Uppercase letter (A-Z)
                      </span>
                      <span className={`flex items-center gap-1.5 ${hasLower ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${hasLower ? 'bg-emerald-600' : 'bg-slate-300'}`} />
                        Lowercase letter (a-z)
                      </span>
                      <span className={`flex items-center gap-1.5 ${hasNumber ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${hasNumber ? 'bg-emerald-600' : 'bg-slate-300'}`} />
                        Digit (0-9)
                      </span>
                    </div>
                  </div>

                  {/* Confirm Password Input */}
                  <div>
                    <label className="block text-xs font-semibold text-[#191C1B] mb-1.5" htmlFor="act-confirm">
                      Confirm password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        id="act-confirm" {...fields.input('act-confirm')}
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        className="w-full h-11 pl-10 pr-3.5 text-sm bg-[#EEF5FD] text-[#191C1B] placeholder-[#89938F] rounded-xl border border-[#D5E2F1] focus:border-[#1E3A2F] focus:ring-2 focus:ring-[#1E3A2F]/15 outline-hidden transition-all font-medium login-input"
                      />
                    </div>
                    {fields.message('act-confirm')}
                    {confirmPassword && (
                      <p className={`text-[11px] mt-1 font-medium ${isMatch ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {isMatch ? '✓ Passwords match' : '✕ Passwords do not match'}
                      </p>
                    )}
                  </div>

                  {/* Actions Button Group */}
                  <div className="pt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="h-11 px-4 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold text-xs transition-all flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to invitation details</span>
                    </button>
                    <button
                      type="submit"
                      disabled={isLoading}
                      className="flex-1 h-11 rounded-xl bg-[#1E3A2F] hover:bg-[#294D3F] active:scale-[0.99] text-white font-semibold text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 login-button login-primary"
                    >
                      {isLoading ? (
                        <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <>
                          <span>Activate account</span>

                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* STEP 3: Activation Completed Successfully */}
              {step === 3 && (
                <div className="text-center py-4 space-y-3 animate-fadeIn">
                  <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto shadow-inner">
                    <CheckCircle2 className="w-10 h-10" />
                  </div>
                  <div>

                    <p className="mt-2 text-xs text-slate-600 max-w-xs mx-auto leading-relaxed">
                      Your account is ready. Redirecting to sign in…
                    </p>
                  </div>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={onNavigateLogin}
                      className="w-full h-11 rounded-xl bg-[#1E3A2F] hover:bg-[#294D3F] text-white font-semibold text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>Sign in</span>

                    </button>
                  </div>
                </div>
              )}


</AuthFlowLayout>;
};
