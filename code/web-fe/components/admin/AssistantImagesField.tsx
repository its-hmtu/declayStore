'use client';

/**
 * M-51: the image gallery inside the assistant's review form.
 *
 * The AI can only ever propose URLs — it has no file to upload. So the review
 * step is the first and often only chance to attach a real photo, and a product
 * created through the assistant would otherwise reach the storefront blank. This
 * reuses the same `uploadImage` endpoint as the manual product screen; anything
 * else would put assistant-created products in a second, subtly different place.
 */

import { useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { uploadImage } from '@/lib/api';
import { adminAuth } from '@/lib/auth';

export default function AssistantImagesField({
  value,
  onChange,
  size = 'md',
}: {
  value: string[];
  onChange: (next: string[]) => void;
  /** `sm` for the variant table, where a full-size tile would wreck the row. */
  size?: 'sm' | 'md';
}) {
  const [uploading, setUploading] = useState(false);
  const box = size === 'sm' ? 'h-12 w-12' : 'h-20 w-20';

  async function add(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const token = adminAuth.getToken();
    if (!file || !token) return;
    setUploading(true);
    try {
      onChange([...value, await uploadImage(file, token)]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      // Reset so re-picking the same file fires `change` again.
      e.target.value = '';
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {value.map((url) => (
        <div key={url} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="" className={`${box} rounded-lg border border-border object-cover`} />
          <button
            type="button"
            onClick={() => onChange(value.filter((u) => u !== url))}
            className="absolute -right-1.5 -top-1.5 rounded-full bg-error p-0.5 text-white"
            aria-label="Remove image"
          >
            <X size={11} />
          </button>
        </div>
      ))}
      <label
        className={`${box} flex cursor-pointer items-center justify-center rounded-lg border border-dashed border-border text-center text-[10px] leading-tight text-text-muted hover:border-brand hover:text-text`}
      >
        {uploading ? 'Uploading…' : '+ Add'}
        <input type="file" accept="image/*" onChange={add} disabled={uploading} className="hidden" />
      </label>
    </div>
  );
}
