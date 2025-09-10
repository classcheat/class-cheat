import { useState } from "react";
import useAuth from "@/utils/useAuth";

export default function SignUpPage() {
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const { signUpWithCredentials } = useAuth();

  const onSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    if (!email || !password || !confirmPassword) {
      setError("Please fill in all fields");
      setLoading(false);
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      setLoading(false);
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters long");
      setLoading(false);
      return;
    }

    try {
      await signUpWithCredentials({
        email,
        password,
        callbackUrl: "/",
        redirect: true,
      });
    } catch (err) {
      const errorMessages = {
        EmailCreateAccount: "This email is already registered. Try signing in instead.",
        CredentialsSignin: "Invalid email or password format.",
        AccessDenied: "You don't have permission to create an account.",
        Configuration: "Account creation isn't working right now. Please try again later.",
      };

      setError(
        errorMessages[err.message] || "Something went wrong. Please try again.",
      );
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F9FC] dark:bg-[#121212] flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="bg-white dark:bg-[#1E1E1E] border border-[#E7ECF3] dark:border-[#2A2A2A] rounded-xl p-8 shadow-lg">
          {/* Header */}
          <div className="text-center mb-8">
            <h1 className="font-poppins font-bold text-3xl text-[#0B0F1A] dark:text-[#E5E7EB] mb-2">
              Join Class Cheat
            </h1>
            <p className="font-inter text-[#6D7A8B] dark:text-[#9CA3AF]">
              Create your account to start studying smarter
            </p>
          </div>

          {/* Form */}
          <form onSubmit={onSubmit} className="space-y-6">
            <div>
              <label className="block font-inter font-medium text-sm text-[#0B0F1A] dark:text-[#E5E7EB] mb-2">
                Email Address
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email"
                className="w-full px-4 py-3 border border-[#D7DBE3] dark:border-[#374151] rounded-lg bg-white dark:bg-[#262626] text-[#0B0F1A] dark:text-[#E5E7EB] placeholder-[#9CA3AF] focus:border-[#30C4B5] focus:outline-none transition-colors"
                required
              />
            </div>

            <div>
              <label className="block font-inter font-medium text-sm text-[#0B0F1A] dark:text-[#E5E7EB] mb-2">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a password"
                className="w-full px-4 py-3 border border-[#D7DBE3] dark:border-[#374151] rounded-lg bg-white dark:bg-[#262626] text-[#0B0F1A] dark:text-[#E5E7EB] placeholder-[#9CA3AF] focus:border-[#30C4B5] focus:outline-none transition-colors"
                required
              />
            </div>

            <div>
              <label className="block font-inter font-medium text-sm text-[#0B0F1A] dark:text-[#E5E7EB] mb-2">
                Confirm Password
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm your password"
                className="w-full px-4 py-3 border border-[#D7DBE3] dark:border-[#374151] rounded-lg bg-white dark:bg-[#262626] text-[#0B0F1A] dark:text-[#E5E7EB] placeholder-[#9CA3AF] focus:border-[#30C4B5] focus:outline-none transition-colors"
                required
              />
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                <p className="text-red-600 text-sm font-medium">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 bg-[#30C4B5] hover:bg-[#29AF9F] active:bg-[#239E8F] text-white rounded-lg font-inter font-semibold text-base transition-colors focus:outline-none focus:ring-2 focus:ring-[#30C4B5] focus:ring-opacity-40 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? "Creating Account..." : "Create Account"}
            </button>
          </form>

          {/* Footer */}
          <div className="mt-6 text-center">
            <p className="font-inter text-sm text-[#6D7A8B] dark:text-[#9CA3AF]">
              Already have an account?{" "}
              <a
                href="/account/signin"
                className="text-[#30C4B5] hover:text-[#29AF9F] font-medium transition-colors"
              >
                Sign in
              </a>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}