import React from 'react';

interface WisdomBrandMarkProps {
  className?: string;
}

export const WisdomBrandMark: React.FC<WisdomBrandMarkProps> = ({ className = 'w-7 h-7' }) => (
  <svg
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`text-black dark:text-white ${className}`}
    aria-hidden="true"
  >
    <path
      d="M5 9.5C5 8.12 6.12 7 7.5 7H16.5V27.5H7.5C6.12 27.5 5 28.62 5 30V9.5Z"
      className="fill-white dark:fill-black"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
    />
    <path
      d="M31 9.5C31 8.12 29.88 7 28.5 7H19.5V27.5H28.5C29.88 27.5 31 28.62 31 30V9.5Z"
      className="fill-white dark:fill-black"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
    />
    <line x1="18" y1="7" x2="18" y2="28" stroke="currentColor" strokeWidth="1.75" />
    <path d="M9 12.5H13.5M9 16.5H13.5M22.5 12.5H27M22.5 16.5H27" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
  </svg>
);
