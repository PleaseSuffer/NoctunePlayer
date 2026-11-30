(() => {
    const main = document.getElementById('main-player');
    const mini = document.getElementById('mini-player');
    const minimize = document.getElementById('btn-minimize');
    const expand = document.getElementById('btn-expand');
    function setCompact(compact, focus = true) {
        const changed = main.classList.contains('minimized') !== compact;
        // Make the destination interactive before moving focus out of the old view.
        const destination = compact ? mini : main;
        destination.inert = false;
        destination.removeAttribute('aria-hidden');
        main.classList.toggle('minimized', compact);
        mini.classList.toggle('active', compact);
        if (focus && changed) {
            const target = compact ? document.getElementById('mini-btn-play-pause') : minimize;
            target.focus({ preventScroll: true });
        }
        const hidden = compact ? main : mini;
        hidden.inert = true;
        hidden.setAttribute('aria-hidden', 'true');
        if (compact && changed) triggerMiniMarquee();
    }
    window.playerView = { setCompact };
    minimize.addEventListener('click', () => setCompact(true));
    expand.addEventListener('click', () => setCompact(false));
    setCompact(false, false);
})();
