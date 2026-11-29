import CustomerHeader from '@/src/components/CustomerHeader';
import Link from 'next/link';

export default function CustomerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#000b1a] text-white">
      {/* 1. KÖZÖS FEJLÉC */}
      <CustomerHeader />
      
      {/* 2. AZ AKTUÁLIS OLDAL TARTALMA */}
      <main className="max-w-6xl mx-auto p-6 md:p-12">
        {children}
      </main>
    </div>
  );
}