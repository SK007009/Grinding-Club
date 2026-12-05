import { useMemo } from "react";
import { useTheme } from "../../context/ThemeContext";

interface Star {
  x: number;
  y: number;
  r: number;
  opacity: number;
  delay: number;
}

function seededStars(count: number): Star[] {
  let seed = 20260402;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  return Array.from({ length: count }, () => ({
    x: random() * 1440,
    y: random() * 380,
    r: 0.35 + random() * 1.05,
    opacity: 0.16 + random() * 0.5,
    delay: random() * 9,
  }));
}

interface ScenePalette {
  skyTop: string;
  skyMid: string;
  skyLow: string;
  skyHorizon: string;
  celestial: string;
  ridge: string;
  cloud: string;
  quartzFaceTop: string;
  quartzFaceMid: string;
  quartzFaceBottom: string;
  quartzSideTop: string;
  quartzSideBottom: string;
  rim: string;
  innerEdge: string;
  innerCore: string;
  innerMid: string;
  bounce: string;
  causeway: string;
  causewayEdge: string;
  water: string;
  waterReflection: string;
  mist: string;
}

/** Satin slate-quartz monolith under a veiled moon. */
const DARK: ScenePalette = {
  skyTop: "#080F18",
  skyMid: "#162436",
  skyLow: "#22344A",
  skyHorizon: "#2A3E55",
  celestial: "#E8D9C2",
  ridge: "#0A1622",
  cloud: "#C3D3E2",
  quartzFaceTop: "#49627E",
  quartzFaceMid: "#395069",
  quartzFaceBottom: "#283C52",
  quartzSideTop: "#203246",
  quartzSideBottom: "#172637",
  rim: "#DCE6F2",
  innerEdge: "#B8833E",
  innerCore: "#FFFBE6",
  innerMid: "#FFF1C2",
  bounce: "#D8B586",
  causeway: "#243646",
  causewayEdge: "#DCE6F2",
  water: "#1B2C3F",
  waterReflection: "#D8B586",
  mist: "#E8C696",
};

/** Sunlit glacier quartz against a rich clear-day sky. */
const LIGHT: ScenePalette = {
  skyTop: "#4BA8E6",
  skyMid: "#8ACCF4",
  skyLow: "#D9F0FC",
  skyHorizon: "#EAF7FF",
  celestial: "#FFFDF8",
  ridge: "#C6E2F5",
  cloud: "#FFFFFF",
  quartzFaceTop: "#D5E8F7",
  quartzFaceMid: "#C3DCEF",
  quartzFaceBottom: "#A9C8E2",
  quartzSideTop: "#9FC2DE",
  quartzSideBottom: "#8BB2D2",
  rim: "#FFFFFF",
  innerEdge: "#D8B586",
  innerCore: "#FFFBE6",
  innerMid: "#FFF1C2",
  bounce: "#F3DDBB",
  causeway: "#D6EDFB",
  causewayEdge: "#FFFFFF",
  water: "#BFE2F7",
  waterReflection: "#FFFFFF",
  mist: "#FFFFFF",
};

/** Front plane: heavily slanted 3/4 perspective, with the arch carved out. */
const FRONT_FACE =
  "M600 118 L1096 58 L1096 822 L600 882 Z " +
  "M760 862 L760 520 C760 392 840 330 882 330 " +
  "C930 330 1004 390 1004 502 L1004 838 Z";

/** Right-hand plane receding into depth. */
const SIDE_FACE = "M1096 58 L1240 132 L1240 790 L1096 822 Z";

/** Smooth luminous interior visible through the arch. */
const ARCH_INTERIOR =
  "M760 862 L760 520 C760 392 840 330 882 330 " +
  "C930 330 1004 390 1004 502 L1004 838 Z";

/** Right inner depth wall seen through the opening. */
const INNER_RIGHT_WALL =
  "M966 512 C966 418 940 372 916 350 L1004 502 L1004 838 L966 852 Z";

/** Inner-left jamb and arch soffit highlight. */
const INNER_EDGE =
  "M760 862 L760 520 C760 392 840 330 882 330 C930 330 1004 390 1004 502";

const CAUSEWAY = "M60 900 L330 900 L966 846 L806 828 Z";

/**
 * Rebuilt gateway: a smooth satin-quartz monolith in a dramatic 3/4 view.
 * No facets, veins, stairs, text, silhouettes or corner glow.
 */
export function ArchwayHeroScene() {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const palette = isLight ? LIGHT : DARK;
  const stars = useMemo(() => seededStars(52), []);

  return (
    <div
      aria-hidden
      className="absolute inset-0 overflow-hidden"
      style={{ backgroundColor: palette.skyTop }}
    >
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id="quartzSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.skyTop} />
            <stop offset="55%" stopColor={palette.skyMid} />
            <stop offset="100%" stopColor={palette.skyLow} />
          </linearGradient>

          <linearGradient id="quartzFace" x1="0.1" y1="0" x2="0.9" y2="1">
            <stop offset="0%" stopColor={palette.quartzFaceTop} />
            <stop offset="52%" stopColor={palette.quartzFaceMid} />
            <stop offset="100%" stopColor={palette.quartzFaceBottom} />
          </linearGradient>

          <linearGradient id="quartzSide" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0%" stopColor={palette.quartzSideTop} />
            <stop offset="100%" stopColor={palette.quartzSideBottom} />
          </linearGradient>

          <linearGradient id="quartzInterior" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor={palette.innerEdge} />
            <stop offset="48%" stopColor={palette.innerMid} />
            <stop offset="100%" stopColor={palette.innerCore} />
          </linearGradient>

          <linearGradient id="quartzInnerWall" x1="0" y1="0" x2="1" y2="0.2">
            <stop offset="0%" stopColor={palette.innerEdge} />
            <stop offset="100%" stopColor={palette.innerMid} stopOpacity="0.7" />
          </linearGradient>

          <radialGradient id="quartzCore" cx="0.5" cy="0.66" r="0.62">
            <stop offset="0%" stopColor={palette.innerCore} stopOpacity="1" />
            <stop offset="55%" stopColor={palette.innerMid} stopOpacity="0.85" />
            <stop offset="100%" stopColor={palette.innerEdge} stopOpacity="0.2" />
          </radialGradient>

          <radialGradient id="quartzBounce" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0%" stopColor={palette.bounce} stopOpacity={isLight ? 0.34 : 0.28} />
            <stop offset="100%" stopColor={palette.bounce} stopOpacity="0" />
          </radialGradient>

          <radialGradient id="quartzCelestialHalo" cx="0.5" cy="0.5" r="0.5">
            <stop
              offset="0%"
              stopColor={palette.celestial}
              stopOpacity={isLight ? 0.8 : 0.24}
            />
            <stop offset="100%" stopColor={palette.celestial} stopOpacity="0" />
          </radialGradient>

          <linearGradient id="quartzWater" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.water} stopOpacity="0.9" />
            <stop offset="100%" stopColor={palette.water} stopOpacity="0.35" />
          </linearGradient>

          <linearGradient id="quartzReflection" x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={palette.waterReflection}
              stopOpacity={isLight ? 0.34 : 0.18}
            />
            <stop offset="100%" stopColor={palette.waterReflection} stopOpacity="0" />
          </linearGradient>

          <linearGradient id="quartzRidge" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.ridge} stopOpacity="0.95" />
            <stop offset="100%" stopColor={palette.ridge} stopOpacity="0.4" />
          </linearGradient>

          <filter id="quartzCloudBlur" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <filter id="quartzWispBlur" x="-40%" y="-60%" width="180%" height="220%">
            <feGaussianBlur stdDeviation="12" />
          </filter>
        </defs>

        {/* Seamless sky reaching every edge and corner */}
        <rect width="1440" height="900" fill="url(#quartzSky)" />
        <rect width="1440" height="900" fill={palette.skyHorizon} opacity={isLight ? 0.08 : 0.12} />

        {/* Veiled moon high left (dark) / low sun (light) */}
        {isLight ? (
          <>
            <circle cx="1196" cy="150" r="180" fill="url(#quartzCelestialHalo)" />
            <circle cx="1196" cy="150" r="26" fill={palette.celestial} opacity="0.9" />
          </>
        ) : (
          <>
            <g fill="#F4F2EE">
              {stars.map((star, index) => (
                <circle
                  key={index}
                  cx={star.x}
                  cy={star.y}
                  r={star.r}
                  className="scene-star"
                  style={
                    {
                      "--star-opacity": star.opacity,
                      animationDelay: `${star.delay}s`,
                    } as React.CSSProperties
                  }
                />
              ))}
            </g>
            <circle cx="300" cy="152" r="132" fill="url(#quartzCelestialHalo)" />
            <circle cx="300" cy="152" r="24" fill={palette.celestial} opacity="0.22" />
          </>
        )}

        {/* Soft clouds behind the gateway */}
        <g filter="url(#quartzCloudBlur)" className="scene-cloud scene-cloud-back">
          <ellipse cx="180" cy="250" rx="150" ry="34" fill={palette.cloud} opacity={isLight ? 0.75 : 0.18} />
          <ellipse cx="272" cy="232" rx="100" ry="26" fill={palette.cloud} opacity={isLight ? 0.7 : 0.16} />
          <ellipse cx="118" cy="260" rx="80" ry="22" fill={palette.cloud} opacity={isLight ? 0.65 : 0.14} />
        </g>
        <g filter="url(#quartzCloudBlur)" className="scene-cloud scene-cloud-mid">
          <ellipse cx="1116" cy="206" rx="160" ry="30" fill={palette.cloud} opacity={isLight ? 0.82 : 0.2} />
          <ellipse cx="1214" cy="184" rx="96" ry="24" fill={palette.cloud} opacity={isLight ? 0.78 : 0.18} />
          <ellipse cx="1042" cy="212" rx="88" ry="20" fill={palette.cloud} opacity={isLight ? 0.72 : 0.16} />
        </g>

        {/* Distant ridges */}
        <path
          d="M0 760 L180 716 L320 750 L470 706 L640 752 L810 714 L980 756 L1140 718 L1290 754 L1440 716 L1440 900 L0 900 Z"
          fill="url(#quartzRidge)"
          opacity={isLight ? 0.85 : 0.9}
        />

        {/* Reflective ground plane */}
        <rect y="816" width="1440" height="84" fill="url(#quartzWater)" />
        <path
          d="M0 816 H1440"
          stroke={isLight ? "#FFFFFF" : "#D8B586"}
          strokeOpacity={isLight ? 0.5 : 0.16}
          strokeWidth="1"
        />
        {[856, 870, 884, 896].map((y, index) => (
          <path
            key={y}
            d={`M${140 + index * 60} ${y} H${1120 - index * 70}`}
            stroke={isLight ? "#FFFFFF" : "#D8B586"}
            strokeOpacity={isLight ? 0.32 : 0.12}
            strokeWidth="1"
          />
        ))}
        <rect x="760" y="860" width="280" height="40" fill="url(#quartzReflection)" />

        {/* Luminous arch interior: warm amber edges into a golden-ivory core */}
        <path d={ARCH_INTERIOR} fill="url(#quartzInterior)" />
        <ellipse cx="884" cy="640" rx="170" ry="210" fill="url(#quartzCore)" />
        <ellipse cx="884" cy="700" rx="230" ry="240" fill="url(#quartzBounce)" />

        {/* Smooth shadowless monolith faces */}
        <path fillRule="evenodd" d={FRONT_FACE} fill="url(#quartzFace)" />
        <path d={SIDE_FACE} fill="url(#quartzSide)" />

        {/* Right inner depth wall visible through the arch */}
        <path d={INNER_RIGHT_WALL} fill="url(#quartzInnerWall)" opacity="0.9" />

        {/* Satin rim highlights, outer and inner edges */}
        <path
          d="M600 118 L1096 58 L1096 822 L600 882 Z"
          fill="none"
          stroke={palette.rim}
          strokeOpacity={isLight ? 0.95 : 0.8}
          strokeWidth="1.6"
        />
        <path
          d="M600 118 L1096 58"
          fill="none"
          stroke={palette.rim}
          strokeOpacity="0.95"
          strokeWidth="2"
        />
        <path
          d="M1096 58 L1240 132 L1240 790 L1096 822"
          fill="none"
          stroke={palette.rim}
          strokeOpacity={isLight ? 0.9 : 0.75}
          strokeWidth="1.4"
        />
        <path
          d={INNER_EDGE}
          fill="none"
          stroke={palette.innerCore}
          strokeOpacity={isLight ? 0.95 : 0.8}
          strokeWidth="2"
        />
        <path
          d="M760 862 L760 520"
          fill="none"
          stroke={palette.rim}
          strokeOpacity={isLight ? 0.8 : 0.6}
          strokeWidth="1.4"
        />

        {/* Smooth perspective causeway into the opening */}
        <path d={CAUSEWAY} fill={palette.causeway} />
        <path
          d="M806 828 L966 846"
          fill="none"
          stroke={palette.causewayEdge}
          strokeOpacity={isLight ? 0.9 : 0.5}
          strokeWidth="1.4"
        />
        <path
          d="M180 894 L930 842"
          fill="none"
          stroke={palette.causewayEdge}
          strokeOpacity={isLight ? 0.6 : 0.28}
          strokeWidth="1"
        />
        <path
          d="M60 900 L330 900"
          fill="none"
          stroke={palette.causewayEdge}
          strokeOpacity={isLight ? 0.8 : 0.4}
          strokeWidth="1.4"
        />

        {/* Foreground wisp */}
        <g
          filter="url(#quartzWispBlur)"
          className="scene-cloud scene-cloud-front"
          opacity={isLight ? 0.55 : 0.35}
        >
          <ellipse cx="700" cy="470" rx="170" ry="26" fill={palette.mist} />
          <ellipse cx="860" cy="458" rx="140" ry="22" fill={palette.mist} />
          <ellipse cx="1010" cy="476" rx="150" ry="24" fill={palette.mist} />
        </g>
      </svg>

      {isLight ? (
        <div className="scene-haze" />
      ) : (
        <>
          <div className="scene-mist scene-mist-a" />
          <div className="scene-mist scene-mist-b" />
          <div className="scene-vignette" />
        </>
      )}
    </div>
  );
}
