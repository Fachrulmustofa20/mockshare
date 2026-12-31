(() => {
  const REPO = 'Fachrulmustofa20/mockshare';
  const RELEASES_PAGE = `https://github.com/${REPO}/releases`;
  const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`;

  // Theme toggle
  const root = document.documentElement;
  const themeBtn = document.getElementById('theme-toggle');
  const savedTheme = localStorage.getItem('mockshare-site-theme');
  if (savedTheme === 'dark') {
    root.classList.add('dark');
  }

  const updateThemeIcon = () => {
    if (!themeBtn) return;
    const isDark = root.classList.contains('dark');
    themeBtn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    themeBtn.textContent = isDark ? '☀️' : '🌙';
  };
  updateThemeIcon();

  themeBtn?.addEventListener('click', () => {
    root.classList.toggle('dark');
    localStorage.setItem('mockshare-site-theme', root.classList.contains('dark') ? 'dark' : 'light');
    updateThemeIcon();
  });

  // Interactive workspace preview tabs
  const tabs = document.querySelectorAll('[data-preview-tab]');
  const panels = document.querySelectorAll('[data-preview-panel]');

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.getAttribute('data-preview-tab');
      tabs.forEach((t) => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      panels.forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      document.querySelector(`[data-preview-panel="${target}"]`)?.classList.add('active');
    });
  });

  // Copy CLI snippet buttons
  document.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const text = btn.getAttribute('data-copy') || '';
      try {
        await navigator.clipboard.writeText(text);
        const prev = btn.textContent;
        btn.textContent = 'Copied';
        setTimeout(() => {
          btn.textContent = prev || 'Copy';
        }, 1500);
      } catch {
        // Ignore clipboard errors in restricted contexts
      }
    });
  });

  // Detect OS for primary Download CTA (excluding mobile UAs like Android/iOS)
  const detectOS = () => {
    const ua = navigator.userAgent.toLowerCase();
    const platform = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
    if (/android|iphone|ipad|ipod/.test(ua)) return 'other';
    if (platform.includes('mac') || ua.includes('macintosh')) return 'mac';
    if (platform.includes('win') || ua.includes('windows')) return 'win';
    if (platform.includes('linux') || ua.includes('linux')) return 'linux';
    return 'other';
  };

  const detectedOS = detectOS();
  const primaryCta = document.getElementById('primary-download-cta');
  const osLabel = {
    mac: 'Download for macOS',
    win: 'Download for Windows',
    linux: 'Download for Linux',
    other: 'Download Desktop App',
  }[detectedOS];

  if (primaryCta) {
    primaryCta.textContent = osLabel;
  }

  // Fetch latest GitHub Release info & asset links
  fetch(LATEST_API, { cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : null))
    .then((release) => {
      if (!release) return;
      const versionBadge = document.getElementById('latest-version-badge');
      if (versionBadge && release.tag_name) {
        versionBadge.textContent = `Latest Release ${release.tag_name} · Free & Local-First`;
      }

      const assets = Array.isArray(release.assets) ? release.assets : [];
      const findAsset = (patterns) =>
        assets.find((a) => patterns.some((re) => re.test(a.name)))?.browser_download_url;

      const macUrl = findAsset([/\.dmg$/i, /\.app\.tar\.gz$/i]) || RELEASES_PAGE;
      const winUrl = findAsset([/setup\.exe$/i, /\.msi$/i]) || RELEASES_PAGE;
      const linuxUrl = findAsset([/\.AppImage$/i, /\.deb$/i, /\.rpm$/i]) || RELEASES_PAGE;

      if (primaryCta) {
        const tagSuffix = release.tag_name ? ` (${release.tag_name})` : '';
        primaryCta.textContent = `${osLabel}${tagSuffix}`;
        primaryCta.setAttribute(
          'href',
          detectedOS === 'mac'
            ? macUrl
            : detectedOS === 'win'
              ? winUrl
              : detectedOS === 'linux'
                ? linuxUrl
                : RELEASES_PAGE
        );
      }

      const map = {
        'dl-mac': macUrl,
        'dl-win': winUrl,
        'dl-linux': linuxUrl,
      };
      Object.entries(map).forEach(([id, url]) => {
        const el = document.getElementById(id);
        if (el && url) el.setAttribute('href', url);
      });

      const activeDlId =
        detectedOS === 'mac' ? 'dl-mac' : detectedOS === 'win' ? 'dl-win' : detectedOS === 'linux' ? 'dl-linux' : null;
      if (activeDlId) {
        const card = document.getElementById(activeDlId)?.closest('.download-card');
        if (card) {
          card.style.borderColor = 'var(--accent-blue)';
          card.style.boxShadow = 'var(--shadow-soft)';
        }
      }
    })
    .catch(() => {
      // Fallback links already point to GitHub Releases
    });
})();
