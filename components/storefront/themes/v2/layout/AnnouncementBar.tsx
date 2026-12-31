'use client';

import React from 'react';
import { Truck, MapPin, Phone, Leaf } from 'lucide-react';

export interface AnnouncementBarProps {
  storePhone?: string;
  onTrackClick?: () => void;
}

export default function AnnouncementBar({
  storePhone = '+1 (909) 379-3678',
  onTrackClick,
}: AnnouncementBarProps) {
  const cleanPhone = storePhone.replace(/[^0-9+]/g, '');

  return (
    <div
      role="region"
      aria-label="Storefront Delivery & Support Notice"
      className="w-full bg-[var(--sf-v2-brand-950)] text-[#f8f0e8] border-b border-[#dab75d]/30 py-1.5 px-4 sm:px-6 lg:px-8"
    >
      <div className="sf-v2-container flex items-center justify-between gap-3 !px-0">
        {/* Left: Cold-Chain Assurance */}
        <div className="hidden lg:flex items-center gap-1.5 text-[11.5px] text-[#f8f0e8]/90 font-medium shrink-0">
          <Leaf className="w-3.5 h-3.5 text-[#f8c868] shrink-0" aria-hidden="true" />
          <span>Fresh Across All 50 US States</span>
        </div>

        {/* Center: Express Air & Overnight Promise */}
        <div className="flex-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-center min-w-0">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#e9ac42]/15 border border-[#dab75d]/50 text-[#f8c868] text-[9.5px] font-semibold uppercase tracking-[0.1em] shrink-0">
            <Truck className="w-3 h-3 text-[#f8c868]" aria-hidden="true" />
            <span>Express Air</span>
          </span>
          <p className="text-[11px] sm:text-xs font-normal text-[#f8f0e8] leading-snug">
            Overnight Cold-Chain via{' '}
            <strong className="font-semibold text-[#f8c868]">FedEx</strong> &amp;{' '}
            <strong className="font-semibold text-[#f8c868]">Southwest</strong>
          </p>
        </div>

        {/* Right: Track Order & Phone */}
        <div className="hidden sm:flex items-center gap-3 text-[11.5px] text-[#f8f0e8]/90 shrink-0">
          {onTrackClick && (
            <>
              <button
                type="button"
                onClick={onTrackClick}
                className="hidden xl:inline-flex items-center gap-1.5 hover:text-[#f8c868] transition-colors cursor-pointer"
              >
                <MapPin className="w-3 h-3 text-[#f8c868] shrink-0" aria-hidden="true" />
                <span className="font-medium">Track Order</span>
              </button>
              <span className="hidden xl:inline text-[#dab75d]/40" aria-hidden="true">
                |
              </span>
            </>
          )}
          <a
            href={`tel:${cleanPhone}`}
            className="inline-flex items-center gap-1.5 hover:text-[#f8c868] transition-colors font-medium"
            aria-label={`Call customer support at ${storePhone}`}
          >
            <Phone className="w-3 h-3 text-[#f8c868] shrink-0" aria-hidden="true" />
            <span>{storePhone}</span>
          </a>
        </div>
      </div>
    </div>
  );
}
