import { createElement } from "react";
import { toast } from "sonner";
import { StatusToast } from "@/components/ui/admin-toaster";

function show(type, message) {
  return toast.custom((id) => createElement(StatusToast, { id, type, message }), { duration: Infinity });
}

export const adminToast = {
  success: (message) => show("success", message),
  error: (message) => show("error", message),
  info: (message) => show("info", message),
};

