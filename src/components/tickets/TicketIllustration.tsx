type Props = { projectType: "event" | "transport"; designKey: string };

const palettes: Record<string, { base: string; accent: string; detail: string }> = {
  "vip-classic": { base: "#241b12", accent: "#d6a84b", detail: "#fff0c2" },
  "elegant-gold": { base: "#4b3510", accent: "#f1cf70", detail: "#fff5d8" },
  "modern-orange": { base: "#7c2d12", accent: "#fb923c", detail: "#ffedd5" },
  "minimal-black": { base: "#111827", accent: "#9ca3af", detail: "#f9fafb" },
  "royal-purple": { base: "#3b0764", accent: "#c084fc", detail: "#f3e8ff" },
  "red-carpet": { base: "#450a0a", accent: "#ef4444", detail: "#fee2e2" },
  "concert-neon": { base: "#2e1065", accent: "#e879f9", detail: "#f5d0fe" },
  "wedding-floral": { base: "#831843", accent: "#f9a8d4", detail: "#fce7f3" },
  "conference-blue": { base: "#172554", accent: "#60a5fa", detail: "#dbeafe" },
  "luxury-marble": { base: "#292524", accent: "#d6d3d1", detail: "#f5f5f4" },
  "retro-classic": { base: "#064e3b", accent: "#fbbf24", detail: "#d1fae5" },
  "green-premium": { base: "#14532d", accent: "#86efac", detail: "#dcfce7" },
};

function EventMotif({ designKey, accent, detail }: { designKey: string; accent: string; detail: string }) {
  if (designKey === "wedding-floral") return <g fill="none" stroke={accent} strokeWidth="5"><path d="M40 180 C110 110 120 30 205 10 M1160 180 C1090 110 1080 30 995 10" /><g fill={detail} stroke={accent} strokeWidth="3"><circle cx="120" cy="78" r="17" /><circle cx="95" cy="58" r="13" /><circle cx="145" cy="48" r="13" /><circle cx="1080" cy="78" r="17" /><circle cx="1105" cy="58" r="13" /><circle cx="1055" cy="48" r="13" /></g></g>;
  if (designKey === "concert-neon") return <g fill={accent}><path d="M70 180V130h28v50zm48 0V92h28v88zm48 0V55h28v125zm48 0V112h28v68zm650 0V112h28v68zm48 0V55h28v125zm48 0V92h28v88zm48 0v38h28v-38z" opacity=".9" /><path d="M350 35L600 10l250 25-250 25z" fill={detail} opacity=".22" /></g>;
  if (designKey === "conference-blue") return <g fill="none" stroke={accent} strokeWidth="7"><path d="M90 180V85h190v95M125 85V48h120v37M1010 180V85h190v95m-155-95V48h120v37" /><path d="M150 110h70m-70 30h70m820-30h70m-70 30h70" stroke={detail} /></g>;
  if (designKey === "retro-classic") return <g><circle cx="600" cy="145" r="110" fill={accent} opacity=".8" /><path d="M470 145h260M490 175h220M525 205h150" stroke={detail} strokeWidth="12" /><path d="M600 10v35M430 42l25 28M770 42l-25 28" stroke={detail} strokeWidth="8" /></g>;
  if (designKey === "red-carpet") return <g><path d="M70 0h180v180H70zM950 0h180v180H950z" fill={accent} opacity=".28" /><path d="M80 0l90 180M240 0l-90 180M960 0l90 180M1120 0l-90 180" stroke={detail} strokeWidth="5" opacity=".7" /><path d="M500 180l100-150 100 150" fill="none" stroke={accent} strokeWidth="9" /></g>;
  if (designKey === "minimal-black") return <g fill="none" stroke={accent} strokeWidth="5"><circle cx="600" cy="95" r="72"/><circle cx="600" cy="95" r="105" opacity=".55"/><path d="M90 160L300 25M1110 160L900 25M400 180h400" /></g>;
  if (designKey === "royal-purple" || designKey === "vip-classic" || designKey === "elegant-gold") return <g><path d="M480 155l-42-82 85 35 77-70 77 70 85-35-42 82z" fill={accent} stroke={detail} strokeWidth="5"/><path d="M500 170h200" stroke={detail} strokeWidth="8"/><circle cx="600" cy="38" r="12" fill={detail}/></g>;
  if (designKey === "luxury-marble") return <g fill="none" stroke={accent} strokeWidth="8"><path d="M0 150C180 20 260 220 430 75S710 10 850 110s220 80 350-35"/><path d="M0 180C180 50 260 250 430 105S710 40 850 140s220 80 350-35" opacity=".5"/><path d="M0 20C180 150 260-50 430 95S710 160 850 60s220-80 350 35" opacity=".35"/></g>;
  if (designKey === "green-premium") return <g fill="none" stroke={accent} strokeWidth="7"><path d="M600 180C430 130 420 25 600 15c180 10 170 115 0 165z"/><path d="M600 175V38M600 95l-90-45m90 75l90-55" stroke={detail}/><path d="M120 180c0-70 65-100 120-85-5 65-45 95-120 85zm760 0c0-70 65-100 120-85-5 65-45 95-120 85z" fill={accent} opacity=".5"/></g>;
  return <g fill="none" stroke={accent} strokeWidth="7"><path d="M70 180V90l110-65 110 65v90M910 180V90l110-65 110 65v90" /><path d="M130 180v-55h100v55m740 0v-55h100v55" stroke={detail}/><circle cx="600" cy="95" r="62" fill={accent} opacity=".3" stroke="none"/><path d="M600 40v110M545 95h110" stroke={detail}/></g>;
}

export default function TicketIllustration({ projectType, designKey }: Props) {
  const palette = palettes[designKey] ?? palettes["modern-orange"];
  return (
    <div className="ticket-illustration overflow-hidden rounded-md" aria-hidden="true">
      <svg viewBox="0 0 1200 200" role="presentation" className="block h-full w-full" preserveAspectRatio="xMidYMid slice">
        <defs><linearGradient id="ticket-illustration-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={palette.base}/><stop offset="1" stopColor={palette.accent}/></linearGradient></defs>
        <rect width="1200" height="200" fill="url(#ticket-illustration-bg)"/>
        {projectType === "transport" ? (
          <g fill="none" stroke={palette.detail} strokeWidth="8" opacity=".95">
            <path d="M0 145h1200" strokeDasharray="30 24" opacity=".7"/>
            <path d="M60 175L300 25h600l240 150" stroke={palette.accent} strokeWidth="15" opacity=".7"/>
            <rect x="430" y="42" width="340" height="105" rx="18" fill={palette.base} stroke={palette.detail} strokeWidth="7"/>
            <rect x="465" y="60" width="90" height="42" rx="6" fill={palette.accent} stroke="none"/>
            <rect x="575" y="60" width="90" height="42" rx="6" fill={palette.accent} stroke="none"/>
            <circle cx="500" cy="151" r="21" fill={palette.base}/><circle cx="700" cy="151" r="21" fill={palette.base}/>
            <path d="M80 42h170m-85-22v44m770-22h170m-85-22v44" />
          </g>
        ) : (
          <>
            <EventMotif designKey={designKey} accent={palette.accent} detail={palette.detail}/>
            <path d="M0 190L160 145 300 190 430 145 600 190 770 145 900 190 1040 145 1200 190V200H0Z" fill={palette.base} opacity=".35"/>
          </>
        )}
      </svg>
    </div>
  );
}
