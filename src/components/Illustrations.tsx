/** 全手绘 SVG：没有外部图片、字体或素材依赖。 */

export function HeroSnake() {
  return (
    <svg
      className="hero-art"
      viewBox="0 0 520 460"
      role="img"
      aria-label="圆润的小蛇在开满小花的草地上，等着和你一起认识新朋友"
    >
      <defs>
        <linearGradient id="hero-sky" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#e3f8ee" />
          <stop offset="55%" stopColor="#fff4d9" />
          <stop offset="100%" stopColor="#ffe8d7" />
        </linearGradient>
        <linearGradient id="hero-snake-body" x1="0" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor="#a8e6b8" />
          <stop offset="58%" stopColor="#88d49d" />
          <stop offset="100%" stopColor="#72c38f" />
        </linearGradient>
        <linearGradient id="hero-snake-head" x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#b5ebc1" />
          <stop offset="75%" stopColor="#86d49c" />
          <stop offset="100%" stopColor="#76c690" />
        </linearGradient>
        <radialGradient id="hero-sun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#ffe39a" />
          <stop offset="80%" stopColor="#ffd978" />
          <stop offset="100%" stopColor="#ffd36e" stopOpacity="0" />
        </radialGradient>
        <clipPath id="hero-frame">
          <path d="M89 63C150 21 264 12 365 39c80 22 138 87 137 171-1 94-41 171-146 208-96 34-208 16-266-45C27 311 8 226 31 150 43 111 56 87 89 63Z" />
        </clipPath>
      </defs>

      <path
        d="M89 63C150 21 264 12 365 39c80 22 138 87 137 171-1 94-41 171-146 208-96 34-208 16-266-45C27 311 8 226 31 150 43 111 56 87 89 63Z"
        fill="url(#hero-sky)"
      />
      <circle cx="409" cy="104" r="62" fill="url(#hero-sun)" className="hero-sun" />
      <g className="cloud hero-cloud hero-cloud--one" fill="#ffffff" opacity="0.94">
        <ellipse cx="115" cy="105" rx="43" ry="20" />
        <circle cx="95" cy="95" r="24" />
        <circle cx="127" cy="86" r="29" />
        <circle cx="156" cy="101" r="21" />
      </g>
      <g className="cloud hero-cloud hero-cloud--two" fill="#ffffff" opacity="0.8">
        <ellipse cx="421" cy="181" rx="31" ry="15" />
        <circle cx="408" cy="170" r="18" />
        <circle cx="433" cy="167" r="20" />
      </g>

      <g clipPath="url(#hero-frame)">
        <path d="M0 364c93-38 173-21 263-3 103 21 169-17 257-13v112H0Z" fill="#c5eacf" />
        <path d="M0 402c94-29 203-18 286-2 92 18 163 4 234-12v72H0Z" fill="#a9dfba" />
        <g className="hero-grass">
          <path d="M67 407c3-25 6-34 12-41M78 406c-2-19 2-30 10-38M55 404c5-14 14-20 20-24" fill="none" stroke="#79bf8f" strokeWidth="5" strokeLinecap="round" />
          <path d="M443 422c3-22 6-32 12-39M455 422c0-17 4-27 12-33" fill="none" stroke="#79bf8f" strokeWidth="5" strokeLinecap="round" />
          <circle cx="68" cy="365" r="5" fill="#fff1b6" />
          <circle cx="470" cy="392" r="4.5" fill="#ffc7cc" />
          <circle cx="22" cy="330" r="4" fill="#ffd1d7" />
        </g>
      </g>

      <g className="hero-sparkles" fill="#ffd36e">
        <path className="sparkle sparkle--one" d="m143 186 4.5 11.5 11.5 4.5-11.5 4.5-4.5 11.5-4.5-11.5-11.5-4.5 11.5-4.5Z" />
        <path className="sparkle sparkle--two" d="m389 302 3.6 8.8 8.8 3.6-8.8 3.6-3.6 8.8-3.6-8.8-8.8-3.6 8.8-3.6Z" fill="#ffabc0" />
        <circle className="sparkle sparkle--three" cx="420" cy="245" r="5" fill="#8fd5c6" />
      </g>

      <g className="hero-nest">
        <ellipse cx="421" cy="389" rx="65" ry="25" fill="#c9976c" />
        <ellipse cx="421" cy="378" rx="55" ry="25" fill="#edc695" />
        <path d="M369 372c17 9 34 11 52 11s35-2 52-11M376 388c13 8 29 11 45 11s34-4 46-12" fill="none" stroke="#b98358" strokeWidth="4" strokeLinecap="round" opacity=".65" />
        <ellipse cx="410" cy="369" rx="9" ry="6" fill="#fff9e8" opacity=".75" />
        <ellipse cx="432" cy="362" rx="8" ry="6" fill="#fff9e8" opacity=".6" />
      </g>

      <g className="hero-snake">
        <path
          d="M329 215c-53-13-76 32-110 55-31 21-71 14-92 43-20 28-5 65 32 76 36 11 70-2 97-18 25-15 48-26 75-20 22 5 45 15 74 10"
          fill="none"
          stroke="#4d9668"
          strokeWidth="56"
          strokeLinecap="round"
        />
        <path
          d="M329 215c-53-13-76 32-110 55-31 21-71 14-92 43-20 28-5 65 32 76 36 11 70-2 97-18 25-15 48-26 75-20 22 5 45 15 74 10"
          fill="none"
          stroke="url(#hero-snake-body)"
          strokeWidth="44"
          strokeLinecap="round"
        />
        <path
          d="M315 199c-42-4-65 36-98 59-30 21-68 15-93 42-13 14-20 31-20 49M251 283c23 5 45 20 69 22"
          fill="none"
          stroke="#c8f2d5"
          strokeWidth="7"
          strokeLinecap="round"
          opacity=".55"
        />
        <g fill="#cbf2d4" opacity=".8">
          <ellipse cx="174" cy="299" rx="8" ry="12" transform="rotate(40 174 299)" />
          <ellipse cx="137" cy="330" rx="7" ry="11" transform="rotate(15 137 330)" />
          <ellipse cx="160" cy="359" rx="9" ry="12" transform="rotate(-25 160 359)" />
          <ellipse cx="207" cy="350" rx="8" ry="11" transform="rotate(-34 207 350)" />
          <ellipse cx="252" cy="317" rx="6.5" ry="10" transform="rotate(-32 252 317)" />
        </g>
        <path d="M378 351c15 6 27 7 42 5" fill="none" stroke="#4d9668" strokeWidth="7" strokeLinecap="round" opacity=".75" />

        <g className="hero-snake__head">
          <path d="M332 91c10-25 12-34 4-48 23 7 31 25 28 42 15-8 27-8 39-2-14 7-21 17-25 29" fill="#8ad59f" stroke="#4d9668" strokeWidth="6" strokeLinejoin="round" />
          <ellipse cx="307" cy="161" rx="79" ry="70" transform="rotate(-8 307 161)" fill="url(#hero-snake-head)" stroke="#4d9668" strokeWidth="7" />
          <ellipse cx="280" cy="150" rx="18" ry="21" fill="#fffdf5" />
          <ellipse cx="335" cy="147" rx="18" ry="21" fill="#fffdf5" />
          <g className="snake-eyes">
            <circle cx="284" cy="153" r="9" fill="#433830" />
            <circle cx="339" cy="150" r="9" fill="#433830" />
            <circle cx="287" cy="150" r="3.2" fill="#ffffff" />
            <circle cx="342" cy="147" r="3.2" fill="#ffffff" />
          </g>
          <ellipse cx="259" cy="185" rx="17" ry="10" fill="#ffb6b4" opacity=".68" />
          <ellipse cx="353" cy="181" rx="15" ry="9" fill="#ffb6b4" opacity=".68" />
          <path d="M296 181c9 16 25 16 36-2" fill="none" stroke="#4b604c" strokeWidth="4.5" strokeLinecap="round" />
          <path d="M317 195c1 12 9 16 10 22 0 5-6 9-11 10-5-1-11-5-10-10 1-6 8-10 11-22Z" fill="#ff8b9b" />
          <circle cx="311" cy="202" r="2.2" fill="#5c5148" />
          <circle cx="329" cy="200" r="2.2" fill="#5c5148" />
          <path d="M262 123c11-6 21-6 30 0M330 119c12-5 22-4 31 3" fill="none" stroke="#4d9668" strokeWidth="3.6" strokeLinecap="round" />
        </g>
      </g>

      <g transform="translate(61 259) rotate(-8)">
        <rect x="0" y="0" width="80" height="72" rx="15" fill="#ffb8bf" stroke="#fff7e9" strokeWidth="6" className="hero-book" />
        <path d="M40 8v56M7 17c11-3 22-1 28 4M73 17c-11-3-22-1-28 4M7 44c11-3 22-1 28 4M73 44c-11-3-22-1-28 4" fill="none" stroke="#fff5e4" strokeWidth="3.6" strokeLinecap="round" />
        <path d="m35 53 5-11 5 11-5 12Z" fill="#ffdb7a" />
      </g>

      <g className="hero-apple" transform="translate(192 128)">
        <path d="M19 15c-9-11-27-3-25 14 2 18 17 32 27 33 9 0 23-12 28-28 5-17-9-30-23-20-2 2-5 2-7 1Z" fill="#ff8e8e" stroke="#e77f7f" strokeWidth="3" />
        <path d="M24 13c0-9 6-15 13-19-1 9-4 15-13 19Z" fill="#7fc78e" />
        <path d="M12 27c2-8 8-11 14-9" fill="none" stroke="#ffd3c8" strokeWidth="4" strokeLinecap="round" opacity=".8" />
      </g>
    </svg>
  );
}

export function CrawlingSnake() {
  return (
    <svg viewBox="0 0 440 190" className="ending-crawler" role="img" aria-label="小蛇吃饱了，摇摇摆摆走回小窝">
      <defs>
        <linearGradient id="crawl-green" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ade7bb" />
          <stop offset="100%" stopColor="#7ac991" />
        </linearGradient>
      </defs>
      <g className="ending-crawler__body">
        <path
          d="M45 118c35 29 67-25 103 3 32 25 65 32 90 2 24-29 1-59-27-52-25 7-15 42 15 45 44 5 80-25 117-17"
          fill="none"
          stroke="#4f996b"
          strokeWidth="58"
          strokeLinecap="round"
        />
        <path
          d="M45 118c35 29 67-25 103 3 32 25 65 32 90 2 24-29 1-59-27-52-25 7-15 42 15 45 44 5 80-25 117-17"
          fill="none"
          stroke="url(#crawl-green)"
          strokeWidth="46"
          strokeLinecap="round"
        />
        <g fill="#cbf2d4" opacity=".8">
          <circle cx="112" cy="122" r="7" />
          <circle cx="190" cy="140" r="7" />
          <circle cx="269" cy="121" r="8" />
          <circle cx="306" cy="100" r="6" />
        </g>
        <g className="ending-crawler__head">
          <ellipse cx="362" cy="107" rx="65" ry="57" fill="#a8e4b6" stroke="#4f996b" strokeWidth="6" />
          <ellipse cx="343" cy="96" rx="12" ry="15" fill="#fffdf5" />
          <ellipse cx="384" cy="95" rx="12" ry="15" fill="#fffdf5" />
          <path d="M344 99c2 5 7 5 9 0M385 98c2 5 7 5 9 0" fill="none" stroke="#453b33" strokeWidth="5" strokeLinecap="round" />
          <ellipse cx="328" cy="121" rx="13" ry="8" fill="#ffb6b4" opacity=".7" />
          <ellipse cx="397" cy="118" rx="12" ry="8" fill="#ffb6b4" opacity=".7" />
          <path d="M354 120c7 10 18 10 27 1" fill="none" stroke="#4b604c" strokeWidth="4" strokeLinecap="round" />
          <path d="M369 131c1 8 6 11 7 15 0 4-4 7-8 7-4 0-8-3-8-7 0-4 6-7 9-15Z" fill="#ff8b9b" />
        </g>
      </g>
    </svg>
  );
}

export function SleepingSnake() {
  return (
    <svg viewBox="0 0 430 310" className="sleeping-snake" role="img" aria-label="蜷在小窝里睡着的小蛇">
      <defs>
        <radialGradient id="nest-rim" cx="0.4" cy="0.2" r="0.9">
          <stop offset="0%" stopColor="#f8d9af" />
          <stop offset="65%" stopColor="#dfad77" />
          <stop offset="100%" stopColor="#bf895b" />
        </radialGradient>
        <linearGradient id="sleep-green" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#b2eac0" />
          <stop offset="100%" stopColor="#77c891" />
        </linearGradient>
      </defs>
      <ellipse cx="215" cy="258" rx="177" ry="42" fill="#c9e2c9" opacity=".55" />
      <g className="sleeping-nest">
        <ellipse cx="215" cy="230" rx="165" ry="57" fill="#c18c5e" />
        <ellipse cx="215" cy="213" rx="146" ry="55" fill="url(#nest-rim)" />
        <path d="M81 213c37 16 82 23 134 23 54 0 101-8 138-25M94 246c37 17 77 25 121 25 47 0 88-8 125-25M116 185c28-17 61-24 99-24 38 0 73 8 99 23" fill="none" stroke="#b47c51" strokeWidth="5" strokeLinecap="round" opacity=".55" />
        <path d="M74 223c21 10 33 14 51 19M351 219c-19 10-32 16-49 21" fill="none" stroke="#e5bb8d" strokeWidth="5" strokeLinecap="round" opacity=".7" />
      </g>
      <g className="sleeping-snake__body">
        <path
          d="M118 203c3-67 56-106 116-95 58 11 104 64 79 111-19 35-72 20-89-9-14-25 5-54 35-54 35 0 54 33 40 59"
          fill="none"
          stroke="#4f996b"
          strokeWidth="52"
          strokeLinecap="round"
        />
        <path
          d="M118 203c3-67 56-106 116-95 58 11 104 64 79 111-19 35-72 20-89-9-14-25 5-54 35-54 35 0 54 33 40 59"
          fill="none"
          stroke="url(#sleep-green)"
          strokeWidth="40"
          strokeLinecap="round"
        />
        <g fill="#cbf2d4" opacity=".8">
          <circle cx="160" cy="144" r="6" />
          <circle cx="216" cy="129" r="6" />
          <circle cx="127" cy="185" r="6" />
          <circle cx="282" cy="180" r="6" />
        </g>
        <g className="sleeping-snake__head">
          <ellipse cx="218" cy="205" rx="57" ry="48" transform="rotate(-12 218 205)" fill="#a8e4b6" stroke="#4f996b" strokeWidth="6" />
          <path d="M191 200c5 5 13 5 18 0M227 195c5 5 13 5 18 0" fill="none" stroke="#4b604c" strokeWidth="4.4" strokeLinecap="round" />
          <ellipse cx="181" cy="215" rx="12" ry="7" fill="#ffb6b4" opacity=".7" />
          <ellipse cx="247" cy="211" rx="12" ry="7" fill="#ffb6b4" opacity=".7" />
          <path d="M207 217c5 7 13 7 19 0" fill="none" stroke="#4b604c" strokeWidth="3.6" strokeLinecap="round" />
          <path d="M219 225c0 6 4 8 4 11 0 3-3 5-6 5s-6-2-6-5c0-3 5-5 8-11Z" fill="#ff8b9b" opacity=".8" />
          <path d="M258 101c8-17 11-22 7-32 14 5 18 19 15 30 9-5 18-5 25 0-9 4-14 10-17 18" fill="#8ad59f" stroke="#4f996b" strokeWidth="5" strokeLinejoin="round" />
        </g>
      </g>
      <g className="ending-zzz" fill="#6ba884" fontFamily="PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif" fontWeight="600">
        <text x="311" y="112" fontSize="30" className="zzz zzz--one">Z</text>
        <text x="337" y="82" fontSize="23" className="zzz zzz--two">z</text>
        <text x="355" y="60" fontSize="18" className="zzz zzz--three">z</text>
      </g>
      <g fill="#ffd26f">
        <path d="m72 94 4 10 10 4-10 4-4 10-4-10-10-4 10-4Z" />
        <circle cx="359" cy="159" r="4" fill="#ffadc3" />
        <circle cx="105" cy="66" r="3.5" fill="#8fd2c7" />
      </g>
    </svg>
  );
}

export function StarIcon({ muted = false }: { muted?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" className={muted ? 'star-muted' : 'star-lit'}>
      <path
        d="M16 2.8c.9 0 1.7.5 2.1 1.4l3 6.3 6.9 1c1.9.3 2.7 2.6 1.3 4l-5 4.9 1.2 6.9c.3 1.9-1.7 3.4-3.4 2.5L16 26.5l-6.1 3.3c-1.7.9-3.7-.6-3.4-2.5l1.2-6.9-5-4.9c-1.4-1.4-.6-3.7 1.3-4l6.9-1 3-6.3c.4-.9 1.2-1.4 2.1-1.4Z"
        fill={muted ? '#e9dfd1' : '#ffd164'}
        stroke={muted ? '#d9c9b4' : '#e7ac3c'}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {!muted && <path d="M12 11.8c1.2-2 3.5-3.4 5.6-3.5" fill="none" stroke="#fff2bf" strokeWidth="2.2" strokeLinecap="round" />}
    </svg>
  );
}

export function SpeakerIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M4 9.5h3.3L12 5.6a.7.7 0 0 1 1.2.5v11.8a.7.7 0 0 1-1.2.5l-4.7-4H4a1 1 0 0 1-1-1v-2.9a1 1 0 0 1 1-1Z" fill="currentColor" />
      <path d="M16 8.8c1.7 1.7 1.7 4.7 0 6.4M18.8 6.3c3 3 3 8.4 0 11.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}
