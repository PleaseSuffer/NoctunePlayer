        function toggleShuffle() {
            isShuffle = !isShuffle;
            if (isShuffle) buildShuffleList();
            else { shuffleList = []; currentShufflePos = -1; }
            btnShuffle.classList.toggle('active', isShuffle);
            miniBtnShuffle.classList.toggle('active', isShuffle);
            appStorage.setItem('player_shuffle', isShuffle ? '1' : '0');
            window.addonEvents?.emit('playback.shuffle');
        }

        function updateRepeatUI() {
            const icons   = ['repeat-off', 'repeat-1', 'repeat'];
            const titles  = [(globalThis.noctuneI18n?.t("playback.repeat.off", {}) ?? "Повтор выключен"), (globalThis.noctuneI18n?.t("playback.repeat.track", {}) ?? "Повторять этот трек"), (globalThis.noctuneI18n?.t("playback.repeat.playlist", {}) ?? "Повторять плейлист")];
            const active  = repeatMode > 0;
            const iconName = icons[repeatMode];

            [btnRepeat, miniBtnRepeat].forEach(btn => {
                btn.innerHTML = `<i data-lucide="${iconName}"></i>`;
                btn.classList.toggle('active', active);
                btn.title = titles[repeatMode];
            });
            lucide.createIcons();
        }

        function setRepeatMode(value) {
            repeatMode = value;
            updateRepeatUI();
            appStorage.setItem('player_repeat', String(repeatMode));
            window.addonEvents?.emit('playback.repeat');
        }
        function toggleRepeat() { setRepeatMode(({ 0: 2, 2: 1, 1: 0 })[repeatMode]); }

        // ========================
        // VIRTUAL SHUFFLE PLAYLIST
        // ========================

        /** Создаёт виртуальный перемешанный плейлист (алгоритм Фишера-Йейтса).
         *  Если currentIndex >= 0, текущий трек ставится на позицию 0 (уже «сыгран»),
         *  остальные треки идут в случайном порядке — курсор встаёт на 0. */
        function createShuffleOrder(length, current) {
            const order = Array.from({ length }, (_, index) => index);
            for (let i = length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [order[i], order[j]] = [order[j], order[i]];
            }
            if (current >= 0) {
                const position = order.indexOf(current);
                if (position > 0) order.unshift(order.splice(position, 1)[0]);
            }
            return order;
        }

        function buildShuffleList() {
            shuffleList = createShuffleOrder(playlistOrder.length, currentIndex);
            currentShufflePos = currentIndex >= 0 ? 0 : -1;
        }

        /** Обновляет currentShufflePos при переходе к треку с orderIndex = orderIdx в shuffle-режиме.
         *  Если трек не найден в shuffleList — перестраиваем список. */
        function syncShufflePos(orderIdx) {
            const pos = shuffleList.indexOf(orderIdx);
            if (pos !== -1) {
                currentShufflePos = pos;
            } else {
                buildShuffleList();
            }
        }

        /** Возвращает следующий orderIndex с учётом isShuffle и repeatMode.
         *  @param {boolean} [forward=true]
         *  @returns {number} orderIndex или -1 если нет следующего трека */
        function getNextTrackIndex(forward = true) {
            if (playlistOrder.length === 0) return -1;
            if (repeatMode === 1) return currentIndex;
            if (forward && window.playbackQueue?.managed) return window.playbackQueue.nextIndex();

            if (isShuffle) {
                if (shuffleList.length === 0) buildShuffleList();
                const pos = forward ? currentShufflePos + 1 : currentShufflePos - 1;
                if (pos >= 0 && pos < shuffleList.length) return shuffleList[pos];
                // Вышли за границы
                if (repeatMode === 2) {
                    // При повторе плейлиста оборачиваем
                    const wrappedPos = ((pos % shuffleList.length) + shuffleList.length) % shuffleList.length;
                    return shuffleList[wrappedPos];
                }
                return -1;
            }

            // Линейный режим
            const next = forward ? currentIndex + 1 : currentIndex - 1;
            if (next >= 0 && next < playlistOrder.length) return next;
            if (repeatMode === 2) return forward ? 0 : playlistOrder.length - 1;
            return -1;
        }

        function toggleMute() {
            isMuted = !isMuted;
            if (isMuted) {
                savedVolumeMute = parseFloat(volumeSlider.value);
                if (window.volumeNode) {
                    window.volumeNode.gain.cancelScheduledValues(audioCtx.currentTime);
                    window.volumeNode.gain.setValueAtTime(0, audioCtx.currentTime);
                }
                // radioAudioElement.volume НЕ трогаем - звук радио идёт через тот же
                // window.volumeNode, что и локальные треки; элемент остаётся на 1 (unity),
                // иначе громкость уйдёт в ноль вдвойне (см. updateVolume ниже).
                updateVolumeIcons(0);
                volumeSlider.value = 0;
                miniVolumeSlider.value = 0;
            } else {
                const volToRestore = savedVolumeMute > 0 ? savedVolumeMute : 0.8;
                updateVolume(volToRestore);
            }
        }

        document.getElementById('main-volume-btn').addEventListener('click', toggleMute);
        document.getElementById('mini-volume-btn').addEventListener('click', toggleMute);
        for (const id of ['speed-zone', 'volume-zone']) {
            const zone = document.getElementById(id), trigger = zone.querySelector('button');
            const close = () => { zone.classList.remove('is-open'); zone.classList.add('is-dismissed'); trigger.setAttribute('aria-expanded', 'false'); };
            zone.addEventListener('pointerenter', () => { zone.classList.remove('is-dismissed'); trigger.setAttribute('aria-expanded', 'true'); });
            zone.addEventListener('pointerleave', () => { if (!zone.matches(':focus-within') && !zone.classList.contains('is-open')) trigger.setAttribute('aria-expanded', 'false'); });
            trigger.addEventListener('click', () => {
                if (id === 'volume-zone') {
                    zone.classList.remove('is-dismissed');
                    trigger.setAttribute('aria-expanded', 'true');
                    return;
                }
                if (zone.classList.contains('speed-control-disabled')) return;
                const open = zone.classList.toggle('is-open');
                zone.classList.toggle('is-dismissed', !open);
                trigger.setAttribute('aria-expanded', String(open));
            });
            zone.addEventListener('focusin', event => { if (!zone.contains(event.relatedTarget)) zone.classList.remove('is-dismissed'); trigger.setAttribute('aria-expanded', String(!zone.classList.contains('is-dismissed'))); });
            zone.addEventListener('focusout', event => { if (!zone.contains(event.relatedTarget)) close(); });
            zone.addEventListener('keydown', event => {
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); trigger.focus(); close(); }
            });
            document.addEventListener('pointerdown', event => { if (!zone.contains(event.target)) close(); });
            if (id === 'speed-zone') {
                const syncDisabled = () => {
                    const disabled = zone.classList.contains('speed-control-disabled');
                    zone.querySelectorAll('button, input').forEach(control => { control.disabled = disabled; });
                    if (disabled && zone.classList.contains('is-open')) close();
                };
                new MutationObserver(syncDisabled).observe(zone, { attributes: true, attributeFilter: ['class'] });
                syncDisabled();
            }
        }
        btnShuffle.addEventListener('click', toggleShuffle);
        miniBtnShuffle.addEventListener('click', toggleShuffle);
        btnRepeat.addEventListener('click', toggleRepeat);
        miniBtnRepeat.addEventListener('click', toggleRepeat);
