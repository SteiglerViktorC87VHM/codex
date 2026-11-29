export default function ForbiddenAccess({ title = "Korlátozott hozzáférés", message = "Nincs jogosultságod megtekinteni ezt az oldalt vagy végrehajtani a műveletet." }: { title?: string; message?: string }) {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center p-8">
      <div className="bg-[#001529]/80 border border-red-500/30 rounded-[2rem] p-12 text-center max-w-lg shadow-2xl backdrop-blur-md animate-in fade-in zoom-in-95 duration-300">
        <div className="w-16 h-16 bg-red-500/10 border border-red-500/20 text-red-400 rounded-2xl flex items-center justify-center text-3xl mx-auto mb-6 shadow-inner">
          🔒
        </div>
        <span className="px-3 py-1 bg-red-500/10 border border-red-500/20 text-red-400 text-[10px] font-black uppercase tracking-widest rounded-full">
          403 - Hozzáférés megtagadva
        </span>
        <h2 className="text-xl font-black text-white uppercase tracking-wider mt-4 mb-2">{title}</h2>
        <p className="text-gray-400 text-xs leading-relaxed">{message}</p>
      </div>
    </div>
  );
}