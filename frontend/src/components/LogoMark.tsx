interface LogoMarkProps {
  className?: string;
}

export default function LogoMark({ className = 'w-8 h-8' }: LogoMarkProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 36 36"
      fill="none"
      role="img"
      aria-label="TUKI BIKES"
    >
      <rect x="1" y="1" width="34" height="34" rx="9" fill="#171A1C" stroke="#2B3032" strokeWidth="2" />
      <circle cx="10.5" cy="23.5" r="5.25" stroke="#27C7C2" strokeWidth="2.1" strokeDasharray="25 8" strokeLinecap="round" />
      <circle cx="25.5" cy="23.5" r="5.25" stroke="#27C7C2" strokeWidth="2.1" strokeDasharray="25 8" strokeLinecap="round" />
      <path d="m10.5 23.5 4.2-9.5 5.4 9.5H10.5Zm4.2-9.5h6.2l4.6 9.5M20.1 23.5l3.1-10" stroke="#B7F34A" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12.6 11.7h4.3M21.8 11.4h4.3" stroke="#A6ADB0" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="20.1" cy="23.5" r="1.45" fill="#B7F34A" />
    </svg>
  );
}
