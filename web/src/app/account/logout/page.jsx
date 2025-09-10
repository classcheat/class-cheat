import useAuth from "@/utils/useAuth";
import { useEffect } from "react";

export default function LogoutPage() {
  const { signOut } = useAuth();

  useEffect(() => {
    const handleSignOut = async () => {
      await signOut({
        callbackUrl: "/account/signin",
        redirect: true,
      });
    };
    handleSignOut();
  }, [signOut]);

  return (
    <div className="min-h-screen bg-[#F7F9FC] dark:bg-[#121212] flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="bg-white dark:bg-[#1E1E1E] border border-[#E7ECF3] dark:border-[#2A2A2A] rounded-xl p-8 shadow-lg text-center">
          <h1 className="font-poppins font-bold text-2xl text-[#0B0F1A] dark:text-[#E5E7EB] mb-4">
            Signing Out...
          </h1>
          <div className="w-8 h-8 border-4 border-[#30C4B5] border-t-transparent rounded-full animate-spin mx-auto"></div>
        </div>
      </div>
    </div>
  );
}