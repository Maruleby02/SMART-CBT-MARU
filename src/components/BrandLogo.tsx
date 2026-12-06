import { useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { SCHOOL_LOGO_URL } from '../services/cbtService';

export function SmartCbtMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="40" height="40" rx="10" fill="#0F2547" />
      <rect x="7" y="10" width="26" height="17" rx="3" stroke="#93C5FD" strokeWidth="2" />
      <path d="M15 31H25" stroke="#60A5FA" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M20 27V31" stroke="#60A5FA" strokeWidth="2.2" strokeLinecap="round" />
      <path
        d="M20 13.5L26.5 16.5L20 19.5L13.5 16.5L20 13.5Z"
        fill="#FFFFFF"
      />
      <path
        d="M16 18.2V21.5C16 22.3 17.8 23.2 20 23.2C22.2 23.2 24 22.3 24 21.5V18.2"
        stroke="#FFFFFF"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SchoolLogo({
  size = 40,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded-lg bg-[#0F2547] text-white flex items-center justify-center shrink-0 ${className}`}
        aria-label="Logo SDN 04 Popayato Barat"
      >
        <GraduationCap className="w-1/2 h-1/2" />
      </div>
    );
  }

  return (
    <img
      src={SCHOOL_LOGO_URL}
      alt="Logo Resmi SDN 04 Popayato Barat"
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className={`object-contain shrink-0 ${className}`}
    />
  );
}
