import { OtpInput, PasswordRequirements } from './AuthFlowFields';
import { AuthFlowLayout, AuthFlowFeedback } from './AuthFlowLayout';
import { authCopy } from '../authMessages';
import { useAuthFields } from './AuthFormFeedback';
import React, { useState, useEffect, useCallback } from 'react';
import { Mail, ShieldCheck, Lock, Eye, EyeOff, RotateCw } from 'lucide-react';
import { authService } from '../../../services/authService';

interface RegisterViewProps {
  onRegistrationComplete: (email: string) => void;
  onNavigateLogin: () => void;
  onNavigateHome: () => void;
}

export const RegisterView: React.FC<RegisterViewProps> = ({
  onRegistrationComplete,
  onNavigateLogin, onNavigateHome
}) => {
  // Step 1: Email Request, Step 2: OTP Verification, Step 3: Name & Password Setup
  const fields = useAuthFields();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [completed, setCompleted] = useState(false);

  // Form fields
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);

  // States
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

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
      fields.setError('reg-email', authCopy.email);
      return;
    }

    setIsLoading(true);
    try {
      const res = await authService.requestRegistration(email);
      if (res.success) {
        setSuccessNotice(res.message);
        setStep(2);
        setResendCooldown(60); // 60s cooldown according to backend otp-cooldown-seconds
      } else {
        setErrorMessage(res.message);
      }
    } catch {
      setErrorMessage('Unable to send the verification request. Please try again.');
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
      fields.setError('reg-otp', authCopy.otpFormat);
      return;
    }

    setIsLoading(true);
    try {
      const res = await authService.verifyOtp(email, otp);
      if (res.success) {
        setSuccessNotice('Email verified. Complete your account.');
        setStep(3);
      } else {
        setErrorMessage(res.message);
      }
    } catch {
      setErrorMessage('Unable to verify the code.');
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
      const res = await authService.resendOtp(email, 'SELF_REGISTER');
      if (res.success) {
        setSuccessNotice('A new verification code has been sent to your email.');
        setResendCooldown(60);
      } else {
        setErrorMessage(res.message);
      }
    } catch {
      setErrorMessage('Unable to resend the verification code.');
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
      fields.setError('reg-name', authCopy.required);
      return;
    }

    if (!isPasswordValid) {
      fields.setError('reg-password', 'Use at least 12 characters, including uppercase, lowercase and a digit.');
      return;
    }

    if (!isPasswordMatch) {
      fields.setError('reg-confirm', authCopy.passwordMismatch);
      return;
    }

    if (!agreeTerms) {
      fields.setError('reg-terms', authCopy.required);
      return;
    }

    setIsLoading(true);
    try {
      const res = await authService.completeRegistration({
        email,
        name: fullName,
        password
      });

      if (res.success) {
        setPassword('');
        setConfirmPassword('');
        setCompleted(true);
      } else {
        setErrorMessage(res.message);
      }
    } catch {
      setErrorMessage('Unable to complete registration.');
    } finally {
      setIsLoading(false);
    }
  };

  const dismissFeedback = useCallback(() => { setErrorMessage(null); setSuccessNotice(null); }, []);
  if (completed) return <AuthFlowLayout busy={isLoading} title="Account created" subtitle="You're ready to sign in with your new account." steps={['Email address', 'Verification', 'Account setup']} step={3} completedThrough={3} onNavigateLogin={() => onRegistrationComplete(email)} onNavigateHome={onNavigateHome}>
    <div className="space-y-5">
      <div role="status" className="rounded-xl bg-emerald-50 p-4 text-emerald-800">
        <ShieldCheck size={28} aria-hidden="true" className="mb-2" />
        <p>Your account has been created successfully.</p>
        <p className="mt-1 break-all font-semibold">{email}</p>
      </div>
      <button type="button" onClick={() => onRegistrationComplete(email)} className="w-full rounded-xl bg-[#1E3A2F] px-4 py-3.5 font-semibold text-white">Back to sign in</button>
    </div>
  </AuthFlowLayout>;
  return <AuthFlowLayout busy={isLoading} title={step===1?'Create your account':step===2?'Verify your email':'Complete your account'} subtitle={step===1?'Enter your email to get started.':step===2?'Enter your verification code.':'Enter your name and choose a password.'} steps={['Email address','Verification','Account setup']} step={step} onNavigateLogin={onNavigateLogin} onNavigateHome={onNavigateHome}>
<AuthFlowFeedback errorTitle="Registration unavailable" error={errorMessage} success={successNotice} onDismiss={dismissFeedback}/>
              {/* STEP 1: Email Form */}
              {step === 1 && (
                <form {...fields.form} onSubmit={handleRequestOtp} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#191C1B] mb-1.5" htmlFor="reg-email">
                      Email address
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
                      Use an email address you can access.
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
                        <span>Send verification code</span>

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
                        Change email
                      </button></div>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-[#191C1B]" htmlFor="reg-otp">
                        Verification code (6 digits)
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
                        <span className="text-slate-500">Didn’t receive the code?</span>
                      <button
                        type="button"
                        onClick={handleResendOtp}
                        disabled={resendCooldown > 0 || isLoading}
                        className="font-semibold text-emerald-700 hover:text-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
                        <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}</span>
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
                        <span>Verify code</span>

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
                      Full name
                    </label>
                    <input id="reg-name" {...fields.input('reg-name')}
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="John Doe"
                      className="w-full h-10 px-3.5 text-sm bg-white text-[#191C1B] placeholder-[#89938F] rounded-xl border border-[#E1D8D6] focus:border-[#1E3A2F] focus:ring-1 focus:ring-[#1E3A2F] outline-hidden font-medium login-input"
                    />
                    {fields.message('reg-name')}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#191C1B] mb-1">
                      Password (minimum 12 characters)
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
                      Confirm password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input id="reg-confirm" {...fields.input('reg-confirm')}
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        className="w-full h-10 pl-9 pr-3.5 text-sm bg-white text-[#191C1B] placeholder-[#89938F] rounded-xl border border-[#E1D8D6] focus:border-[#1E3A2F] focus:ring-1 focus:ring-[#1E3A2F] outline-hidden font-medium login-input"
                      />
                    </div>
                    {fields.message('reg-confirm')}
                    {confirmPassword && (
                      <p className={`text-[10px] mt-1 ${isPasswordMatch ? 'text-emerald-600 font-semibold' : 'text-rose-600 font-semibold'}`}>
                        {isPasswordMatch ? '✓ Passwords match' : '✕ Passwords do not match'}
                      </p>
                    )}
                  </div>

                  <div className="pt-1">
                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input id="reg-terms" {...fields.input('reg-terms')}
                        type="checkbox" required
                        checked={agreeTerms}
                        onChange={(e) => setAgreeTerms(e.target.checked)}
                        className="mt-0.5 rounded text-[#1E3A2F]"
                      />
                      <span className="text-[11px] text-slate-600">
                        I agree to the system’s Terms of Service and Privacy Policy.
                      </span>
                    </label>
                    {fields.message('reg-terms')}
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
                        <span>Create account</span>

                      </>
                    )}
                  </button>
                </form>
              )}


</AuthFlowLayout>;
};
