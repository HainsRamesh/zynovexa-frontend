import { useState, useEffect, useCallback, forwardRef } from "react";
import { Button } from "@/components/ui/button";
import { OTPInput } from "./OTPInput";
import { Loader2, Mail, CheckCircle, RefreshCw, ArrowLeft, AlertCircle } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface EmailVerificationProps {
  email: string;
  onVerified: () => void;
  onBack: () => void;
}

export const EmailVerification = forwardRef<HTMLDivElement, EmailVerificationProps>(({
  email,
  onVerified,
  onBack,
}, ref) => {
  const [otp, setOtp] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(60);
  const [error, setError] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const { toast } = useToast();
  const { completeVerification } = useAuth();

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (resendCooldown > 0) {
      timer = setTimeout(() => setResendCooldown((prev) => prev - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const handleVerify = useCallback(async () => {
    if (otp.length !== 8) {
      setError("Please enter all 8 digits");
      return;
    }

    setIsVerifying(true);
    setError("");

    try {
      const result = await api.auth.verifyOtp(email, otp);
      await completeVerification(result.accessToken, result.refreshToken);

      setIsSuccess(true);
      toast({
        title: "Email verified! ✓",
        description: "Your account is now active. Redirecting...",
      });
      setTimeout(onVerified, 1000);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Verification failed. Please try again.";
      setError(message);
      toast({ title: "Verification failed", description: message, variant: "destructive" });
      setOtp("");
    } finally {
      setIsVerifying(false);
    }
  }, [otp, email, onVerified, toast, completeVerification]);

  const handleResend = useCallback(async () => {
    if (resendCooldown > 0) return;

    setIsResending(true);
    setError("");

    try {
      await api.auth.resendOtp(email);
      toast({
        title: "Code sent!",
        description: "Check your email for the new 8-digit verification code.",
      });
      setResendCooldown(60);
      setOtp("");
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Failed to resend code";
      toast({ title: "Failed to resend", description: message, variant: "destructive" });
    } finally {
      setIsResending(false);
    }
  }, [email, resendCooldown, toast]);

  // Auto-submit when OTP is complete
  useEffect(() => {
    if (otp.length === 8 && !isVerifying && !isSuccess) {
      handleVerify();
    }
  }, [otp, isVerifying, isSuccess, handleVerify]);

  if (isSuccess) {
    return (
      <div ref={ref} className="space-y-6 text-center py-6 animate-in fade-in-0 duration-300">
        <div className="flex justify-center">
          <div className="h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center animate-in zoom-in-50 duration-300">
            <CheckCircle className="h-8 w-8 text-primary" />
          </div>
        </div>
        <div>
          <h2 className="text-2xl font-bold mb-2">Email Verified!</h2>
          <p className="text-muted-foreground">
            Your account is now active. Redirecting you in...
          </p>
        </div>
        <div className="flex justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  return (
    <div ref={ref} className="space-y-6 text-center py-6">
      <div className="flex justify-center">
        <div className="h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center">
          <Mail className="h-8 w-8 text-primary" />
        </div>
      </div>

      <div className="space-y-1">
        <h2 className="text-2xl font-bold">Verify your email</h2>
        <p className="text-muted-foreground">
          We've sent an 8-digit code to
        </p>
        <p className="font-medium text-foreground break-all px-4">{email}</p>
      </div>

      <div className="space-y-4 pt-2 px-2">
        <OTPInput
          length={8}
          value={otp}
          onChange={(val) => {
            setOtp(val);
            setError("");
          }}
          disabled={isVerifying}
          error={!!error}
        />

        {error && (
          <div
            className="flex items-center justify-center gap-2 text-sm text-destructive animate-in fade-in-0 slide-in-from-top-1"
            role="alert"
          >
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <Button
          onClick={handleVerify}
          disabled={otp.length !== 8 || isVerifying}
          variant="hero"
          className="w-full"
          size="lg"
        >
          {isVerifying ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
              Verifying...
            </>
          ) : (
            <>
              <CheckCircle className="h-4 w-4 mr-2" />
              Verify Email
            </>
          )}
        </Button>
      </div>

      <div className="space-y-3 pt-2">
        <p className="text-sm text-muted-foreground">
          Didn't receive the code?
        </p>
        <Button
          variant="outline"
          onClick={handleResend}
          disabled={resendCooldown > 0 || isResending}
          className="gap-2"
        >
          {isResending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className={cn("h-4 w-4", resendCooldown > 0 && "opacity-50")} />
          )}
          {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend Code"}
        </Button>
      </div>

      <Button
        variant="ghost"
        onClick={onBack}
        className="text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4 mr-2" />
        Use a different email
      </Button>
    </div>
  );
});

EmailVerification.displayName = "EmailVerification";
