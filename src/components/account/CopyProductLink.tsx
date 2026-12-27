"use client";

import { useState } from "react";

type CopyProductLinkProps = {
  url: string;
};

export default function CopyProductLink({ url }: CopyProductLinkProps) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);

  async function copyLink() {
    setCopied(false);
    setError(false);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(true);
    }
  }

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={copyLink}
        className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        aria-label="Copy public product link"
      >
        {copied ? "Link copied!" : "Copy Link"}
      </button>
      {error ? (
        <span role="status" className="text-xs text-red-700">
          Could not copy the link. Please open the product and copy its address.
        </span>
      ) : null}
    </div>
  );
}
