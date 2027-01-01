import { OtpInput, PasswordRequirements } from './AuthFlowFields';
import { AuthFlowLayout, AuthFlowFeedback } from './AuthFlowLayout';
import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PlainKey } from '../../../i18n/translate';
import { useAuthFields } from './AuthFormFeedback';
import React, { useState, useEffect, useCallback } from 'react';
import { Mail, ShieldCheck, Lock, Eye, EyeOff, RotateCw } from 'lucide-react';
import { authService } from '../../../services/authService';

interface RegisterViewProps {
  onRegistrationComplete: (email: string) => void;
  onNavigateLogin: () => void;
  onNavigateHome: () => void;
}

const STEPS: PlainKey[] = ['auth.emailAddress', 'register.stepVerify', 'register.stepSetup'];

export const RegisterView: React.FC<RegisterViewProps> = ({
  onRegistrationComplete,
  onNavigateLogin, onNavigateHome
}) => {
  // Step 1: Email Request, Step 2: OTP Verification, Step 3: Name & Password Setup
  const t = useTranslate();
  const fields = useAuthFields();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [completed, setCompleted] = useState(false);

  // Form fields
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [verificationToken, setVerificationToken] = useState(''); // memory only; never stored
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // States
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<PlainKey | null>(null);
  const [successNotice, setSuccessNotice] = useState<PlainKey | null>(null);

  // Resend OTP countdown
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);


  // Password rules validation (Backend: >= 12 chars, upper, lower, digit)
  const hasMinLength = password.length >= 12;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const isPasswordValid = hasMinLength && hasUpper && hasLower && hasNumber;
  const isPasswordMatch = password && confirmPassword && password === confirmPassword;

  // STEP 1: Request Registration OTP
  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessNotice(null);

    if (!email.trim() || !email.includes('@')) {
      fields.setError('reg-email', 'auth.email');
      return;
    }

    setIsLoading(true);
    try {
      const res = await authService.requestRegistration(email);
      if (res.continueToCode) {
        setSuccessNotice(res.code);
        setOtp('');
        setVerificationToken('');
        setStep(2);
        setResendCooldown(60); // 60s cooldown according to backend otp-cooldown-seconds
      } else {
        setErrorMessage(res.code);
      }
    } catch {
      setErrorMessage('register.sendFailed');
    } finally {
      setIsLoading(false);
    }
  };

  // STEP 2: Verify OTP
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessNotice(null);

    if (otp.trim().length !== 6) {
      fields.setError('reg-otp', 'auth.otpFormat');
      return;
    }

    setIsLoading(true);
    try {
      const res = await authService.verifyOtp(email, otp);
      if (res.success) {
        setVerificationToken(res.verificationToken ?? '');
        setSuccessNotice('register.verified');
        setStep(3);
      } else {
        setErrorMessage(res.code);
      }
    } catch {
      setErrorMessage('register.verifyFailed');
    } finally {
      setIsLoading(false);
    }
  };

  // RESEND OTP
  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isLoading) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      // Not /otp/resend: it sends nothing when an earlier code of an unfinished registration was already accepted.
      const res = await authService.requestRegistration(email);
      if (res.continueToCode) {
        setSuccessNotice(res.success ? 'register.resent' : res.code);
        setResendCooldown(60);
      } else {
        setErrorMessage(res.code);
      }
    } catch {
      setErrorMessage('register.resendFailed');
    } finally {
      setIsLoading(false);
    }
  };

  // STEP 3: Complete Registration
  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessNotice(null);

    if (!fullName.trim()) {
      fields.setError('reg-name', 'auth.required');
      return;
    }

    if (!isPasswordValid) {
      fields.setError('reg-password', 'auth.passwordRules');
      return;
    }

    if (!isPasswordMatch) {
      fields.setError('reg-confirm', 'auth.passwordMismatch');
      return;
    }

    setIsLoading(true);
    try {
      const res = await authService.completeRegistration({
        email,
        name: fullName,
        password,
        verificationToken
      });

      if (res.success) {
        setPassword('');
        setConfirmPassword('');
        setVerificationToken('');
        setCompleted(true);
      } else if (res.verificationRequired) {
        // The accepted code cannot be used again, so go back to the code step; "Resend code" requests a new one.
        setVerificationToken('');
        setOtp('');
        setStep(2);
        setErrorMessage(res.code);
      } else {
        setErrorMessage(res.code);
      }
    } catch {
      setErrorMessage('register.completeFailed');
    } finally {
      setIsLoading(false);
    }
  };

  const dismissFeedback = useCallback(() => { setErrorMessage(null); setSuccessNotice(null); }, []);
  if (completed) return <AuthFlowLayout busy={isLoading} title="register.doneTitle" subtitle="register.doneSubtitle" steps={STEPS} step={3} completedThrough={3} onNavigateLogin={() => onRegistrationComplete(email)} onNavigateHome={onNavigateHome}>
    <div className="space-y-5">
      <div role="status" className="rounded-xl bg-emerald-50 p-4 text-emerald-800">
        <ShieldCheck size={28} aria-hidden="true" className="mb-2" />
        <p>{t('register.done')}</p>
        <p className="mt-1 break-all font-semibold">{email}</p>
      </div>
      <button type="button" onClick={() => onRegistrationComplete(email)} className="login-button login-primary">{t('auth.backToSignIn')}</button>
    </div>
  </AuthFlowLayout>;
  return <AuthFlowLayout busy={isLoading} title={`register.title${step}`} subtitle={`register.subtitle${step}`} steps={STEPS} step={step} onNavigateLogin={onNavigateLogin} onNavigateHome={onNavigateHome}>
<AuthFlowFeedback errorTitle="register.failedTitle" error={errorMessage} success={successNotice} onDismiss={dismissFeedback}/>
              {/* STEP 1: Email Form */}
              {step === 1 && (
                <form {...fields.form} onSubmit={handleRequestOtp} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#191C1B] mb-1.5" htmlFor="reg-email">
                      {t('auth.emailAddress')}
                    </label>
                    <div className="relative">
                      <Mail className="w-5 h-5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        id="reg-email" {...fields.input('reg-email')}
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="yourname@example.com"
                        className="w-full h-11 pl-11 pr-3.5 text-sm bg-white text-[#191C1B] placeholder-[#89938F] rounded-xl border border-[#E1D8D6] focus:border-[#1E3A2F] focus:ring-2 focus:ring-[#1E3A2F]/15 outline-hidden transition-all font-medium login-input"
                      />
                    </div>
                    {fields.message('reg-email')}
                    <p className="text-[11px] text-[#6D7974] mt-1.5">
                      {t('register.emailHint')}
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-11 rounded-xl bg-[#1E3A2F] hover:bg-[#294D3F] text-white font-semibold text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 login-button login-primary"
                  >
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>{t('auth.sendCode')}</span>

                      </>
                    )}
                  </button>
                </form>
              )}

              {/* STEP 2: OTP Verification Form */}
              {step === 2 && (
                <form {...fields.form} onSubmit={handleVerifyOtp} className="space-y-3">
<div className="auth-flow-email-row"><span>{email}</span><button
                        type="button"
                        onClick={() => setStep(1)}
                        className="text-xs text-emerald-700 hover:underline font-semibold cursor-pointer"
                      >
                        {t('auth.changeEmail')}
                      </button></div>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-[#191C1B]" htmlFor="reg-otp">
                        {t('register.codeLabel')}
                      </label>

                    </div>
                    <div className="relative">

                      <OtpInput id="reg-otp" {...fields.input('reg-otp')}
                        type="text"
                        maxLength={6}
                        required pattern="[0-9]{6}"
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                        placeholder="123456"
                        className="w-full h-11 pl-11 pr-3.5 text-base font-mono tracking-widest bg-white text-[#191C1B] placeholder-[#89938F] rounded-xl border border-[#E1D8D6] focus:border-[#1E3A2F] focus:ring-2 focus:ring-[#1E3A2F]/15 outline-hidden transition-all font-bold login-input"
                      />
                    </div>
                    {fields.message('reg-otp')}
                    <div className="flex items-center justify-between mt-2 text-xs">
                        <span className="text-slate-500">{t('register.noCode')}</span>
                      <button
                        type="button"
                        onClick={handleResendOtp}
                        disabled={resendCooldown > 0 || isLoading}
                        className="font-semibold text-emerald-700 hover:text-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
                        <span>{resendCooldown > 0 ? t('register.resendIn', { seconds: resendCooldown }) : t('auth.resendCode')}</span>
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-11 rounded-xl bg-[#1E3A2F] hover:bg-[#294D3F] text-white font-semibold text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 login-button login-primary"
                  >
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>{t('register.verifyCode')}</span>

                      </>
                    )}
                  </button>
                </form>
              )}

              {/* STEP 3: Complete Profile & Password */}
              {step === 3 && (
                <form {...fields.form} onSubmit={handleComplete} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#191C1B] mb-1">
                      {t('contact.fullName')}
                    </label>
                    <input id="reg-name" {...fields.input('reg-name')}
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={t('register.namePlaceholder')}
                      className="w-full h-10 px-3.5 text-sm bg-white text-[#191C1B] placeholder-[#89938F] rounded-xl border border-[#E1D8D6] focus:border-[#1E3A2F] focus:ring-1 focus:ring-[#1E3A2F] outline-hidden font-medium login-input"
                    />
                    {fields.message('reg-name')}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#191C1B] mb-1">
                      {t('register.passwordLabel')}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input id="reg-password" {...fields.input('reg-password')}
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="w-full h-10 pl-9 pr-10 text-sm bg-white text-[#191C1B] placeholder-[#89938F] rounded-xl border border-[#E1D8D6] focus:border-[#1E3A2F] focus:ring-1 focus:ring-[#1E3A2F] outline-hidden font-medium login-input"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {fields.message('reg-password')}

                    <PasswordRequirements password={password}/>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#191C1B] mb-1">
                      {t('auth.confirmPassword')}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input id="reg-confirm" {...fields.input('reg-confirm')}
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={t('auth.reenter')}
                        className="w-full h-10 pl-9 pr-3.5 text-sm bg-white text-[#191C1B] placeholder-[#89938F] rounded-xl border border-[#E1D8D6] focus:border-[#1E3A2F] focus:ring-1 focus:ring-[#1E3A2F] outline-hidden font-medium login-input"
                      />
                    </div>
                    {fields.message('reg-confirm')}
                    {confirmPassword && (
                      <p className={`text-[10px] mt-1 ${isPasswordMatch ? 'text-emerald-600 font-semibold' : 'text-rose-600 font-semibold'}`}>
                        {t(isPasswordMatch ? 'auth.matches' : 'auth.matchesNot')}
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-11 rounded-xl bg-[#1E3A2F] hover:bg-[#294D3F] text-white font-semibold text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 login-button login-primary"
                  >
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>{t('register.submit')}</span>

                      </>
                    )}
                  </button>
                </form>
              )}


</AuthFlowLayout>;
};
