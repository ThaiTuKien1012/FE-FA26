import { OtpInput, PasswordRequirements } from './AuthFlowFields';
import { AuthFlowLayout, AuthFlowFeedback } from './AuthFlowLayout';
import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PlainKey } from '../../../i18n/translate';
import { useAuthFields } from './AuthFormFeedback';
import React, { useState, useCallback } from "react";
import { Mail, ShieldCheck } from "lucide-react";
import { authService } from "../../../services/authService";

interface Props {
  onNavigateLogin: () => void;
  onNavigateHome: () => void;
}

export const ForgotPasswordView: React.FC<Props> = ({ onNavigateLogin, onNavigateHome }) => {
  const t = useTranslate();
  const fields = useAuthFields();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState<PlainKey | null>(null);
  const [error, setError] = useState<PlainKey | null>(null);
  const [loading, setLoading] = useState(false);

  const requestCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    const result = await authService.requestPasswordReset(email.trim());
    setLoading(false);
    if (!result.success) {
      setError(result.code);
      return;
    }
    setMessage(result.code);
    setStep(2);
  };
  const resetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (password !== confirm) {
      fields.setError("reset-confirm", 'auth.passwordMismatch');
      return;
    }
    setLoading(true);
    const result = await authService.confirmPasswordReset(
      email.trim(),
      otp.trim(),
      password,
    );
    setLoading(false);
    if (!result.success) {
      setError(result.code);
      return;
    }
    setStep(3);
  };

  const dismissFeedback = useCallback(() => { setError(null); setMessage(null); }, []);
  return <AuthFlowLayout busy={loading} title={`forgot.title${step}`} subtitle={`forgot.subtitle${step}`} steps={['auth.emailAddress', 'forgot.submit']} step={step} onNavigateLogin={onNavigateLogin} onNavigateHome={onNavigateHome}>
<AuthFlowFeedback errorTitle="forgot.failedTitle" error={error} success={message} onDismiss={dismissFeedback}/>
          {step === 1 && (
            <form {...fields.form} onSubmit={requestCode} className="space-y-3">

              <label className="block text-sm font-semibold">
                {t('auth.emailAddress')}
                <div className="relative mt-2">
                  <Mail className="absolute left-3 top-3 h-5 w-5 text-[#89938F]" />
                  <input
                    id="reset-email"
                    {...fields.input('reset-email')}
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="yourname@example.com"
                    className="w-full rounded-xl border border-[#E1D8D6] p-3 pl-11 outline-none focus:border-[#1E3A2F] login-input"
                  />
                </div>
              </label>
              {fields.message('reset-email')}
              <button
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1E3A2F] px-4 py-3.5 font-semibold text-white disabled:opacity-60 login-button login-primary"
              >
                {t(loading ? 'forgot.sending' : 'auth.sendCode')}{" "}

              </button>
            </form>
          )}
          {step === 2 && (
            <form {...fields.form} onSubmit={resetPassword} className="space-y-3">
              <div className="auth-flow-email-row"><span>{email}</span><button
                type="button"
                onClick={() => setStep(1)}
                className="hover:underline"
              >
                {t('auth.changeEmail')}
              </button></div>

              <label className="block text-sm font-semibold">
                {t('auth.verificationCode')}
                <OtpInput id="reset-code"
                  {...fields.input('reset-code')}
                  required
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="000000"
                  className="mt-2 w-full rounded-xl border border-[#E1D8D6] p-3 tracking-[0.3em] outline-none focus:border-[#1E3A2F] login-input"
                />
              </label>
              {fields.message('reset-code')}
              <label className="block text-sm font-semibold">
                {t('auth.newPassword')}
                <input
                  id="reset-password"
                  {...fields.input('reset-password')}
                  required
                  minLength={12}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('auth.min12')}
                  className="mt-2 w-full rounded-xl border border-[#E1D8D6] p-3 outline-none focus:border-[#1E3A2F] login-input"
                />
              </label>
              {fields.message('reset-password')}
<PasswordRequirements password={password}/>
              <label className="block text-sm font-semibold">
                {t('forgot.confirm')}
                <input
                  id="reset-confirm"
                  {...fields.input('reset-confirm')}
                  required
                  minLength={12}
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder={t('auth.reenter')}
                  className="mt-2 w-full rounded-xl border border-[#E1D8D6] p-3 outline-none focus:border-[#1E3A2F] login-input"
                />
              </label>
              {fields.message('reset-confirm')}
              <button
                disabled={loading}
                className="w-full rounded-xl bg-[#1E3A2F] px-4 py-3.5 font-semibold text-white disabled:opacity-60 login-button login-primary"
              >
                {t(loading ? 'forgot.resetting' : 'forgot.submit')}
              </button>

            </form>
          )}
          {step === 3 && (
            <div className="space-y-3 text-center">
              <ShieldCheck className="mx-auto h-12 w-12 text-emerald-600" />
              <button
                onClick={onNavigateLogin}
                className="login-button login-primary"
              >
                {t('common.signIn')}
              </button>
            </div>
          )}

</AuthFlowLayout>;
};
