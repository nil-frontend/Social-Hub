"use client";

import React from "react";
import { Toaster } from "react-hot-toast";

export const ToastProvider: React.FC = () => {
  return (
    <Toaster
      position="bottom-right"
      gutter={8}
      toastOptions={{
        duration: 4000,
        style: {
          borderRadius: "6px",
          background: "#ffffff",
          color: "#111827",
          border: "1px solid #e5e7eb",
          fontSize: "13px",
          padding: "10px 14px",
          boxShadow: "0 4px 12px rgba(0, 0, 0, 0.06)",
          maxWidth: "380px",
        },
        success: {
          iconTheme: {
            primary: "#059669",
            secondary: "#ffffff",
          },
        },
        error: {
          duration: 5500,
          iconTheme: {
            primary: "#e11d48",
            secondary: "#ffffff",
          },
        },
      }}
    />
  );
};
