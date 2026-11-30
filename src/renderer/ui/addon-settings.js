(function initAddonSettings() {
    const api = window.noctune?.addons;
    if (!api) return;
    const panel = document.getElementById('panel-addons');
    const list = document.getElementById('addons-list');
    const status = document.getElementById('addons-status');
    const integrations = document.getElementById('addon-integrations');
    window.addonSettingsControls = { dropdown };
    const hasPanel = addon => !!addon.ui?.integrations && (addon.grants || AddonPermissions.expand(addon.permissions)).includes('ui.integrations');
    let addons = [], busy = false, reloadSequence = 0;
    api.onOpenSettings?.(async target => {
        if (target.kind !== 'extension') return;
        try {
            await reload();
            const card = [...list.children, ...integrations.children].find(item => item.dataset.addonId === target.id);
            window.openSettingsPanel(card?.closest('.settings-panel')?.id || 'panel-addons');
            if (card) { card.tabIndex = -1; card.focus({ preventScroll: true }); card.scrollIntoView({ block: 'center', behavior: 'instant' }); }
        } catch (error) { status.textContent = error.message; }
    });
    const updates = new Map();
    const dynamicControls = new Set();
    async function sourceOptions(field, value) {
        let available = [];
        try {
            if (field.source === 'appearance.schemes') available = (window.addonContributions?.schemes() || []).map(item=>({value:item.reference,label:item.name + ' · ' + item.provider}));
            else if (field.source === 'backgrounds') available = (await window.addonPlayer.listBackgrounds()).map(item=>({value:item.id,label:item.name}));
        } catch (_) { /* Keep saved selections if a source is temporarily unavailable. */ }
        const options = [...field.options,...available].filter((item,index,items)=>items.findIndex(other=>other.value===item.value)===index);
        if (!options.some(item=>item.value===value)) options.push({value,label:field.source==='backgrounds'?(globalThis.noctuneI18n?.t("ui.addonSettings.selectedWallpaperUnavailable", {}) ?? "Выбранные обои недоступны"):(globalThis.noctuneI18n?.t("ui.addonSettings.selectedSchemeUnavailable", {}) ?? "Выбранная схема недоступна"),disabled:true});
        return options;
    }
    let sourceTimer;
    function refreshSources() {
        clearTimeout(sourceTimer);
        sourceTimer = setTimeout(() => {
            for (const item of dynamicControls) {
                if (!item.control.wrapper.isConnected) { dynamicControls.delete(item); continue; }
                sourceOptions(item.field,item.control.input.value).then(options=>{ if(item.control.wrapper.isConnected)item.control.updateOptions(options); });
            }
        },100);
    }
    document.addEventListener('addon-contributions-changed',refreshSources);
    window.addonEvents?.on(event=>{ if(event.type==='backgrounds.changed')refreshSources(); });
    const node = (tag, className, text) => {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    };
    let openedDropdown = null;
    function closeDropdown() { openedDropdown?.close(); }
    document.addEventListener('click', event => {
        if (openedDropdown && !openedDropdown.wrapper.contains(event.target) && !openedDropdown.menu.contains(event.target)) closeDropdown();
    });
    document.addEventListener('scroll', event => {
        if (openedDropdown && !openedDropdown.menu.contains(event.target)) openedDropdown.place();
    }, true);
    window.addEventListener('resize', closeDropdown);
    function dropdown(field, value, id) {
        const wrapper = node('div', 'viz-type-dropdown-wrapper performance-dropdown addon-select');
        const input = node('button', 'viz-type-dropdown-btn'); input.type = 'button'; input.value = value;
        input.setAttribute('aria-haspopup', 'listbox'); input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-controls', id + '-options');
        const text = node('span', 'pd-label'), chevron = node('span', 'pd-chevron');
        chevron.append(AddonPermissionView.icon('ChevronDown', 'addon-dropdown-chevron'));
        input.append(text, chevron); wrapper.append(input);
        const menu = node('div', 'viz-type-dropdown-menu addon-dropdown-menu'); menu.id = id + '-options';
        menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', field.label);
        let options = [];
        function updateOptions(next) {
            close(); field = {...field,options:next}; menu.replaceChildren();
            options = next.map(option => {
            const control = node('button', 'viz-type-menu-item', option.label); control.type = 'button';
            control.disabled = !!option.disabled;
            control.setAttribute('role', 'option'); control.dataset.value = option.value; control.tabIndex = -1;
            control.addEventListener('click', () => {
                input.value = option.value; sync(); close(); input.focus({ preventScroll: true });
                input.dispatchEvent(new Event('change', { bubbles: true }));
            });
            menu.append(control); return control;
            });
            sync();
        }
        function sync() {
            text.textContent = field.options.find(option => option.value === input.value)?.label || '';
            for (const option of options) {
                const selected = option.dataset.value === input.value;
                option.classList.toggle('active', selected); option.setAttribute('aria-selected', String(selected));
            }
        }
        function close() {
            input.classList.remove('open'); input.setAttribute('aria-expanded', 'false');
            if (openedDropdown?.input === input) openedDropdown = null;
            // Removing a focused option emits focusout synchronously. Mark it closed first.
            menu.remove();
        }
        function place() {
            const rect = input.getBoundingClientRect(), below = innerHeight - rect.bottom - 12, above = rect.top - 12;
            const down = below >= Math.min(280, options.length * 34 + 10) || below >= above;
            const width = Math.min(rect.width, innerWidth - 16);
            menu.style.width = width + 'px'; menu.style.maxHeight = Math.max(0, Math.min(280, down ? below : above)) + 'px';
            menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + 'px';
            menu.style.top = (down ? rect.bottom + 4 : rect.top - menu.getBoundingClientRect().height - 4) + 'px';
        }
        function open(focus = false) {
            if (input.disabled) return;
            closeDropdown(); sync(); document.body.append(menu); menu.classList.add('open');
            place();
            input.classList.add('open'); input.setAttribute('aria-expanded', 'true');
            openedDropdown = { wrapper, menu, input, close, place };
            if (focus) (options.find(option => !option.disabled && option.classList.contains('active')) || options.find(option=>!option.disabled))?.focus({ preventScroll: true });
        }
        input.addEventListener('click', () => { if (openedDropdown?.input === input) close(); else open(); });
        input.addEventListener('change', sync);
        function keydown(event) {
            if (event.key === 'Escape') { event.preventDefault(); close(); input.focus({ preventScroll: true }); }
            if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                event.preventDefault();
                if (openedDropdown?.input !== input) { open(true); return; }
                const enabled = options.filter(option=>!option.disabled), index = enabled.indexOf(document.activeElement);
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? enabled.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length;
                enabled[next]?.focus({ preventScroll: true });
            }
        }
        wrapper.addEventListener('keydown', keydown); menu.addEventListener('keydown', keydown);
        function focusout(event) {
            if (openedDropdown?.input === input && !wrapper.contains(event.relatedTarget) && !menu.contains(event.relatedTarget)) close();
        }
        wrapper.addEventListener('focusout', focusout); menu.addEventListener('focusout', focusout);
        updateOptions(field.options); return { wrapper, input, sync, updateOptions };
    }
    function button(label, action, target, disabled = false) {
        const control = node('button', 'btn', label); control.type = 'button'; control.disabled = disabled;
        control.addEventListener('click', () => task(() => action(control)));
        target.append(control); return control;
    }
    function actionSection() {
        const element = node('details', 'addon-actions addon-disclosure'); element.dataset.addonSection = 'actions';
        const summary = AddonPermissionView.summary(globalThis.noctuneI18n?.t('ui.addonSettings.actions') ?? 'Действия расширения', 'Zap');
        const count = node('span', 'addon-action-count'); summary.insertBefore(count, summary.lastElementChild);
        element.append(summary);
        const groups = new Map();
        let total = 0;
        return {
            element,
            add(group, label, symbol, action, { primary = false } = {}) {
                if (!groups.has(group)) {
                    const section = node('section', 'addon-action-group'); section.dataset.actionGroup = group;
                    const key = 'ui.addonSettings.actionGroup.' + group;
                    section.append(node('h4', 'addon-action-group-title', globalThis.noctuneI18n?.t(key) || group));
                    const order = { commands: 0, settings: 1, updates: 2 };
                    const next = [...element.children].find(section => order[section.dataset.actionGroup] > order[group]);
                    element.insertBefore(section, next || null); groups.set(group, section);
                }
                const control = button('', action, groups.get(group));
                control.className = 'addon-action-button' + (primary ? ' is-primary' : '');
                control.append(AddonPermissionView.icon(symbol, 'addon-action-icon'), node('span', '', label));
                count.textContent = String(++total); return control;
            },
        };
    }
    async function task(action) {
        if (busy) return;
        busy = true; panel.setAttribute('aria-busy', 'true');
        try { await action(); }
        catch (error) { status.textContent = error.message || (globalThis.noctuneI18n?.t("ui.addonSettings.couldNotPerformAction", {}) ?? "Не удалось выполнить действие"); document.getElementById('addon-integrations-status').textContent = status.textContent; }
        finally { busy = false; panel.setAttribute('aria-busy', 'false'); }
    }
    function runtimeStatus(addon) {
        if (addon.broken) return (globalThis.noctuneI18n?.t("ui.addonSettings.corruptedPackage", {}) ?? "Повреждённый пакет");
        if (!addon.compatible) return (globalThis.noctuneI18n?.t("ui.addonSettings.anotherNoctuneVersionIsRequired", {}) ?? "Требуется другая версия Noctune");
        if (!addon.enabled) return (globalThis.noctuneI18n?.t("ui.addonSettings.disabled", {}) ?? "Выключено");
        const state = window.addonHost?.state(addon.id);
        return state?.status === 'error' ? state.message : state?.status === 'running' ? (globalThis.noctuneI18n?.t("ui.addonSettings.running", {}) ?? "Работает") : (globalThis.noctuneI18n?.t("ui.addonSettings.starting", {}) ?? "Запускается…");
    }
    function updateRuntime() {
        for (const addon of addons) {
            for (const card of [...list.children,...integrations.children].filter(element => element.dataset.addonId === addon.id)) {
            card.querySelector('.addon-runtime-status').textContent = runtimeStatus(addon);
            const running = addon.enabled && window.addonHost?.state(addon.id)?.status === 'running';
            card.querySelectorAll('[data-addon-command]').forEach(control => { control.disabled = !running; });
            }
        }
    }
    async function reload() {
        const sequence = ++reloadSequence, nextAddons = await api.list();
        const nextList = document.createDocumentFragment(), nextIntegrations = document.createDocumentFragment();
        const nextControls = new Set();
        if (!nextAddons.length) nextList.append(node('div', 'settings-card addons-empty', (globalThis.noctuneI18n?.t("ui.addonSettings.noExtensionsYetAddAPackageFromAFileOrLink", {}) ?? "Расширений пока нет. Добавьте пакет из файла или по ссылке.")));
        for (const addon of nextAddons) {
            const card = node('article', 'settings-card addon-card'); card.dataset.addonId = addon.id;
            const header = node('div', 'addon-card-header');
            const info = node('div', 'addon-card-info');
            if (addon.artwork?.banner) { const banner = node('img', 'addon-banner'); banner.src = addon.artwork.banner; banner.alt = ''; banner.addEventListener('error', () => banner.remove()); card.append(banner); }
            if (addon.artwork?.icon) { const icon = node('img', 'addon-icon'); icon.src = addon.artwork.icon; icon.alt = ''; icon.addEventListener('error', () => icon.remove()); header.append(icon); }
            info.append(node('h3', 'addon-name', addon.name), node('div', 'settings-row-desc', addon.broken ? addon.id : `${addon.type === 'integration' ? (globalThis.noctuneI18n?.t("addonInstall.app.integration", {}) ?? "Интеграция") : (globalThis.noctuneI18n?.t("addonInstall.app.addOn", {}) ?? "Дополнение")} · ${addon.version} · ${addon.author}`));
            if (addon.verifiedPublisher) {
                const badge = node('span', 'addon-verified-publisher', (globalThis.noctuneI18n?.t("addonStore.app.officialExtension", {}) ?? "Официальное расширение"));
                badge.prepend(AddonPermissionView.icon('BadgeCheck', 'addon-verified-icon'));
                badge.title = (globalThis.noctuneI18n?.t("ui.addonSettings.signatureVerifiedUsingTheKeyBundledWithNoctune", {p0: (addon.verifiedPublisher)}) ?? "Подпись {p0} проверена по ключу, встроенному в Noctune".replace(/\{(p\d+)\}/g, (_, k) => ({p0: (addon.verifiedPublisher)})[k] ?? "{"+k+"}"));
                info.append(badge);
            }
            const headerControls = node('div', 'addon-card-controls');
            header.append(info, headerControls);
            if (!addon.broken) {
                const toggle = node('label', 'toggle-switch'), input = node('input'); input.type = 'checkbox'; input.checked = addon.enabled; input.disabled = !addon.compatible;
                input.setAttribute('aria-label', (globalThis.noctuneI18n?.t("ui.addonSettings.enable", {}) ?? "Включить ") + addon.name);
                input.addEventListener('change', () => {
                    const enabled = input.checked;
                    if (busy) { input.checked = !enabled; return; }
                    task(async () => { try { await api.setEnabled(addon.id, enabled); await changed(); } catch (error) { input.checked = !enabled; throw error; } });
                });
                toggle.append(input, node('span', 'slider-round')); headerControls.append(toggle);
            }
            card.append(header, node('p', 'settings-row-desc', addon.description), node('div', 'addon-runtime-status settings-row-desc', runtimeStatus(addon)));
            const actions = actionSection();
            if (!addon.broken) {
                for (const command of hasPanel(addon) ? [] : addon.commands) {
                    const control = actions.add('commands', command.title, 'Zap', () => window.addonHost.command(addon.id, command.id));
                    control.dataset.addonCommand = command.id;
                }
                if (addon.signed && (addon.update || addon.verifiedPublisher === 'Noctune')) actions.add('updates', (globalThis.noctuneI18n?.t("ui.addonSettings.checkForUpdate", {}) ?? "Проверить обновление"), 'RefreshCw', () => check(addon));
                if (updates.has(addon.id)) actions.add('updates', (globalThis.noctuneI18n?.t("ui.addonSettings.updateTo", {}) ?? "Обновить до ") + updates.get(addon.id).version, 'Download', () => showReview(updates.get(addon.id)), { primary: true });
                if (addon.rollbackAvailable) actions.add('updates', (globalThis.noctuneI18n?.t("ui.addonSettings.restorePreviousVersion", {}) ?? "Вернуть предыдущую версию"), 'History', async () => {
                    if (!window.confirm((globalThis.noctuneI18n?.t("ui.addonSettings.restoreThePreviousVersionOf", {p0: (addon.name)}) ?? "Вернуть предыдущую версию «{p0}»?".replace(/\{(p\d+)\}/g, (_, k) => ({p0: (addon.name)})[k] ?? "{"+k+"}")))) return;
                    await api.rollback(addon.id); await changed(); status.textContent = (globalThis.noctuneI18n?.t("ui.addonSettings.previousVersionRestored", {}) ?? "Предыдущая версия восстановлена");
                });
            }
            const removeSlot = node('div', 'addon-remove-slot');
            const remove = button('', async () => {
                if (!window.confirm((globalThis.noctuneI18n?.t("ui.addonSettings.removeAndItsSettings", {p0: (addon.name)}) ?? "Удалить «{p0}» и его настройки?".replace(/\{(p\d+)\}/g, (_, k) => ({p0: (addon.name)})[k] ?? "{"+k+"}")))) return;
                await api.remove(addon.id); await changed(); status.textContent = (globalThis.noctuneI18n?.t("ui.addonSettings.extensionRemoved", {}) ?? "Расширение удалено");
            }, removeSlot);
            remove.className = 'addon-remove-button';
            remove.title = globalThis.noctuneI18n?.t('ui.addonSettings.removeExtension', {name: addon.name}) ?? `Удалить расширение «${addon.name}»`;
            remove.setAttribute('aria-label', remove.title);
            remove.append(AddonPermissionView.icon('Trash2', 'addon-remove-icon'));
            headerControls.append(removeSlot);
            if (!addon.broken) {
                const detail = node('details', 'addon-details addon-disclosure'); detail.append(AddonPermissionView.summary((globalThis.noctuneI18n?.t("ui.addonSettings.permissionsAndUpdates", {}) ?? "Разрешения и обновления"), 'ShieldCheck'));
                detail.dataset.addonSection = 'permissions';
                const permissions = node('ul', 'addon-permission-list');
                AddonPermissionView.render(permissions, addon);
                if (addon.permissions.length) detail.append(permissions);
                if (!addon.permissions.length) detail.append(node('div', 'settings-row-desc', (globalThis.noctuneI18n?.t("ui.addonSettings.noAdditionalPermissionsRequested", {}) ?? "Дополнительные разрешения не запрашиваются")));
                if (addon.network?.origins.length) {
                    const origins = node('ul', 'addon-permission-list');
                    AddonPermissionView.renderNetwork(origins, addon);
                    detail.append(origins);
                }
                detail.append(node('div', 'settings-row-desc', addon.signed ? (globalThis.noctuneI18n?.t("ui.addonSettings.packageSignedByPublisher", {}) ?? "Пакет подписан издателем") : (globalThis.noctuneI18n?.t("ui.addonSettings.unsignedLocalPackage", {}) ?? "Локальный пакет без подписи")));
                detail.append(node('div', 'settings-row-desc', addon.signed && (addon.update || addon.verifiedPublisher === 'Noctune') ? (globalThis.noctuneI18n?.t("ui.addonSettings.updatesAreCheckedManually", {}) ?? "Обновления проверяются вручную") : (globalThis.noctuneI18n?.t("ui.addonSettings.updateByInstallingANewPackageFromAFile", {}) ?? "Обновление: установите новый пакет из файла")));
                card.append(detail);
            }
            if (!addon.broken && hasPanel(addon)) {
                actions.add('settings', (globalThis.noctuneI18n?.t("ui.addonSettings.configureIntegration", {}) ?? "Настроить интеграцию"), 'Settings2', () => { document.querySelector('[data-panel="panel-integrations"]').click(); document.getElementById('integration-addon-'+addon.id)?.scrollIntoView({block:'start'}); });
                const integration = node('article','settings-card integration-card addon-card'); integration.id='integration-addon-'+addon.id; integration.dataset.addonId=addon.id;
                if(addon.artwork?.banner){const banner=node('img','addon-banner');banner.src=addon.artwork.banner;banner.alt='';banner.addEventListener('error',()=>banner.remove());integration.append(banner);}
                const heading=node('div','addon-card-header'),info=node('div','addon-card-info');
                if(addon.artwork?.icon){const icon=node('img','addon-icon');icon.src=addon.artwork.icon;icon.alt='';icon.addEventListener('error',()=>icon.remove());heading.append(icon);}
                info.append(node('h3','addon-name',addon.ui.integrations.title),node('p','addon-runtime-status settings-row-desc',runtimeStatus(addon)));
                const toggle=node('label','toggle-switch'),enabled=node('input');enabled.type='checkbox';enabled.checked=addon.enabled;enabled.disabled=!addon.compatible;enabled.setAttribute('aria-label',(globalThis.noctuneI18n?.t("ui.addonSettings.enable", {}) ?? "Включить ")+addon.name);
                enabled.addEventListener('change',()=>task(async()=>{await api.setEnabled(addon.id,enabled.checked);await changed();}));toggle.append(enabled,node('span','slider-round'));heading.append(info,toggle);
                integration.append(heading,node('p','settings-row-desc',addon.ui.integrations.description||addon.description));
                const controls=node('div','addons-toolbar');
                const profile=Object.keys(addon.credentials||{})[0];
                if(profile&&addon.enabled){
                    const pkg=(await api.runtime()).find(item=>item.manifest.id===addon.id);
                    if(pkg){const state=await api.services(addon.id,pkg.digest,'credentials.status',{profile}).catch(()=>({configured:false}));
                        if(!state.configured)button((globalThis.noctuneI18n?.t("ui.addonSettings.connect", {}) ?? "Подключить"),async()=>{const result=await api.services(addon.id,pkg.digest,'credentials.configure',{profile});if(result.configured){window.addonEvents.emit('settings.credentials',{addonId:addon.id,profile,configured:true});await reload();}},controls);}
                }
                const library=node('div','integration-library-slot');library.dataset.librarySlot=addon.id;
                integration.append(controls,library); await renderConfiguration(addon,integration,nextControls); nextIntegrations.append(integration);
            } else if (!addon.broken && (addon.settings || addon.oauth || addon.credentials)) await renderConfiguration(addon,card,nextControls);
            if (actions.element.querySelector('.addon-action-button')) card.insertBefore(actions.element, card.querySelector(':scope > .addon-disclosure'));
            nextList.append(card);
        }
        if (sequence !== reloadSequence) return;
        const content = panel.closest('.settings-content'), scrollTop = content?.scrollTop;
        // Keep the current layout until the replacement is complete, including open details.
        for (const [current, next] of [[list,nextList],[integrations,nextIntegrations]]) {
            for (const card of next.children) {
                const previous = [...current.children].find(item=>item.dataset.addonId===card.dataset.addonId);
                const details = previous?.querySelectorAll('.addon-disclosure');
                card.querySelectorAll('.addon-disclosure').forEach(detail=>{ detail.open=!![...(details || [])].find(previous=>previous.dataset.addonSection===detail.dataset.addonSection)?.open; });
            }
        }
        closeDropdown(); addons = nextAddons;
        list.replaceChildren(nextList); integrations.replaceChildren(nextIntegrations);
        dynamicControls.clear(); for (const item of nextControls) dynamicControls.add(item);
        if (content) content.scrollTo({top:scrollTop,behavior:'instant'});
        updateRuntime(); document.dispatchEvent(new Event('settings-sections-changed'));
        document.dispatchEvent(new Event('addon-integrations-rendered'));
    }
    async function renderConfiguration(addon, card, controls) {
        const section = node('details', 'addon-configuration addon-disclosure'); section.append(AddonPermissionView.summary(hasPanel(addon)?(globalThis.noctuneI18n?.t("ui.addonSettings.connectionAndOptions", {}) ?? "Подключение и параметры"):(globalThis.noctuneI18n?.t("addonPermissions.extensionSettings", {}) ?? "Настройки расширения"), 'Settings2'));
        section.dataset.addonSection = 'configuration';
        if(hasPanel(addon)&&addon.commands.length){const actions=actionSection();for(const command of addon.commands){const control=actions.add('commands',command.title,'Zap',()=>window.addonHost.command(addon.id,command.id));control.dataset.addonCommand=command.id;}card.append(actions.element);}
        let values = await api.settings(addon.id), saving = Promise.resolve();
        const visibility = () => { for (const row of section.querySelectorAll('[data-setting-key]')) { const when=addon.settings[row.dataset.settingKey].visibleWhen; row.hidden=!!when && values[when.field]!==when.equals; } };
        const ordered = hasPanel(addon) ? [...new Set([...addon.ui.integrations.sections.flatMap(section=>section.fields),...Object.keys(addon.settings||{})])] : Object.keys(addon.settings||{});
        for (const key of ordered) {
            const field=addon.settings[key];
            const row = node('div', 'settings-row addon-setting'), info = node('div', 'addon-setting-info');
            const controlId = 'addon-' + addon.id + '-' + key;
            const panelSection = hasPanel(addon) ? addon.ui.integrations.sections.find(group=>group.fields.includes(key)) : null;
            if (panelSection && panelSection.fields[0] === key) section.append(node('h4','settings-section-title',panelSection.title));
            row.dataset.settingKey = key;
            const label = node('label', 'settings-row-label', field.label); label.htmlFor = controlId; info.append(label);
            if (field.description) info.append(node('p', 'settings-row-desc', field.description));
            row.append(info);
            let input, wrapper, selectControl, refreshDirectory;
            if (field.type === 'toggle') {
                wrapper = node('label', 'toggle-switch'); input = node('input'); input.type = 'checkbox'; input.checked = values[key]; wrapper.append(input, node('span', 'slider-round'));
            } else if (field.type === 'select' || field.type === 'directory') {
                const selectField = field.type === 'directory' ? {...field,options:[{value:'app',label:(globalThis.noctuneI18n?.t("downloads.locations.application") ?? "В папку приложения")},{value:'downloads',label:(globalThis.noctuneI18n?.t("downloads.locations.downloads") ?? "В папку загрузок")},{value:'custom',label:(globalThis.noctuneI18n?.t("downloads.locations.custom") ?? "Выбранная папка")}]} : field.source ? {...field,options:await sourceOptions(field,values[key])} : field;
                selectControl = dropdown(selectField, values[key], controlId);
                if (field.source) controls.add({field,control:selectControl});
                input = selectControl.input; wrapper = selectControl.wrapper;
                if (field.type === 'directory') {
                    wrapper = node('div', 'addon-directory'); wrapper.append(selectControl.wrapper);
                    const path = node('div', 'settings-row-desc addon-directory-path'), actions = node('div', 'addons-toolbar');
                    const call = async action => {
                        const pkg = (await api.runtime()).find(pkg => pkg.manifest.id === addon.id);
                        if (!pkg) throw new Error((globalThis.noctuneI18n?.t("downloads.enableExtension") ?? "Включите расширение для настройки папки"));
                        return api.services(addon.id, pkg.digest, 'downloads.folder', {setting:key,action});
                    };
                    const choose = button((globalThis.noctuneI18n?.t("downloads.selectFolder") ?? "Выбрать папку"), async () => { const result = await call('choose'); if (!result.canceled) path.textContent = result.path; }, actions, !addon.enabled);
                    button((globalThis.noctuneI18n?.t("downloads.openFolder") ?? "Открыть папку"), () => call('open'), actions, !addon.enabled);
                    refreshDirectory = async () => {
                        choose.hidden = values[key] !== 'custom';
                        if (!addon.enabled) { path.textContent = (globalThis.noctuneI18n?.t("downloads.enableExtension") ?? "Включите расширение для настройки папки"); return; }
                        try { const result = await call('status'); path.textContent = result.path || (globalThis.noctuneI18n?.t("downloads.noFolder") ?? "Папка не выбрана"); }
                        catch (error) { path.textContent = error.message; }
                    };
                    wrapper.append(path, actions); await refreshDirectory();
                }
            } else {
                input = node('input', field.type === 'slider' ? 'addon-range' : 'integration-text-input addon-input'); input.type = field.type === 'slider' ? 'range' : field.type === 'number' ? 'number' : 'text'; input.value = values[key];
                if (['slider','number'].includes(field.type)) { input.min = field.min; input.max = field.max; input.step = field.step; }
                if (field.type === 'text') input.maxLength = field.maxLength || 500;
            }
            input.id = controlId;
            if (field.type === 'slider') { wrapper = node('div', 'scene-range-controls addon-slider'); const output = node('output', 'scene-parameter-value', String(values[key])); output.htmlFor = controlId; const update = () => { output.value = input.value; input.setAttribute('aria-valuetext', input.value); }; input.addEventListener('input', update); input.addEventListener('change', update); update(); wrapper.append(input, output); }
            input.addEventListener('change', async () => {
                const previous = values[key], value = field.type === 'toggle' ? input.checked : ['slider','number'].includes(field.type) ? Number(input.value) : input.value;
                const hadFocus = document.activeElement === input;
                input.disabled = true;
                const pending = saving.then(async () => { values = await api.setSettings(addon.id, { ...values, [key]: value }); visibility(); window.addonEvents.emit('settings.changed', { addonId: addon.id, values, key }); await refreshDirectory?.(); });
                saving = pending.catch(() => {});
                try { await pending; }
                catch (error) { if (field.type === 'toggle') input.checked = previous; else input.value = previous; selectControl?.sync(); status.textContent = error.message; }
                finally { input.disabled = false; if (hadFocus && document.activeElement === document.body) input.focus({ preventScroll: true }); }
            });
            row.append(wrapper || input); section.append(row);
        }
        visibility();
        for (const [profile, config] of Object.entries(addon.credentials || {})) {
            const row=node('div','settings-row addon-setting'),info=node('div','addon-setting-info'),controls=node('div','addons-toolbar'),message=node('p','settings-row-desc',addon.enabled?(globalThis.noctuneI18n?.t("ui.addonSettings.keyStatusNotChecked", {}) ?? "Статус ключа не проверен"):(globalThis.noctuneI18n?.t("ui.addonSettings.enableTheExtensionToConfigureIt", {}) ?? "Включите расширение для настройки"));
            info.append(node('div','settings-row-label',config.name),message); row.append(info,controls);
            const grants=addon.grants||AddonPermissions.expand(addon.permissions);
            async function credential(action) {
                const pkg=(await api.runtime()).find(pkg=>pkg.manifest.id===addon.id); if(!pkg)throw new Error((globalThis.noctuneI18n?.t("ui.addonSettings.enableExtension", {}) ?? "Включите расширение"));
                const result=await api.services(addon.id,pkg.digest,'credentials.'+action,{profile});
                if(action==='status')message.textContent=result.configured?(globalThis.noctuneI18n?.t("ui.addonSettings.keySaved", {}) ?? "Ключ сохранён"):result.secureStorage?(globalThis.noctuneI18n?.t("ui.addonSettings.keyNotConfigured", {}) ?? "Ключ не настроен"):(globalThis.noctuneI18n?.t("ui.addonSettings.osSecureStorageUnavailable", {}) ?? "Защищённое хранилище ОС недоступно");
                else {if(grants.includes('credentials.status'))await credential('status');if(action==='disconnect'||result.configured===true)window.addonEvents.emit('settings.credentials',{addonId:addon.id,profile,configured:action==='configure'&&result.configured===true});}
            }
            if(grants.includes('credentials.configure'))button((globalThis.noctuneI18n?.t("ui.addonSettings.configureKey", {}) ?? "Настроить ключ"),()=>credential('configure'),controls,!addon.enabled);
            if(grants.includes('credentials.disconnect'))button((globalThis.noctuneI18n?.t("ui.addonSettings.deleteKey", {}) ?? "Удалить ключ"),()=>credential('disconnect'),controls,!addon.enabled);
            if(addon.enabled&&grants.includes('credentials.status'))await credential('status').catch(error=>{message.textContent=error.message;});
            section.append(row);
        }
        for (const [provider, config] of Object.entries(addon.oauth || {})) {
            const row = node('div', 'settings-row addon-setting'), info = node('div', 'addon-setting-info'), controls = node('div', 'addons-toolbar'), message = node('p', 'settings-row-desc', addon.enabled ? (globalThis.noctuneI18n?.t("ui.addonSettings.signInStatusNotChecked", {}) ?? "Статус входа не проверен") : (globalThis.noctuneI18n?.t("ui.addonSettings.enableTheExtensionToSignIn", {}) ?? "Включите расширение для входа"));
            info.append(node('div', 'settings-row-label', config.name), message); row.append(info, controls);
            async function auth(action) {
                const packages = await api.runtime(), pkg = packages.find(pkg => pkg.manifest.id === addon.id);
                if (!pkg) throw new Error((globalThis.noctuneI18n?.t("ui.addonSettings.enableExtension", {}) ?? "Включите расширение"));
                const result = await api.services(addon.id, pkg.digest, 'oauth.' + action, { provider });
                if (action === 'status') message.textContent = result.connected ? (globalThis.noctuneI18n?.t("ui.addonSettings.signedIn", {}) ?? "Вход выполнен") : result.secureStorage === false ? (globalThis.noctuneI18n?.t("ui.addonSettings.osSecureStorageUnavailable", {}) ?? "Защищённое хранилище ОС недоступно") : (globalThis.noctuneI18n?.t("ui.addonSettings.notSignedIn", {}) ?? "Вход не выполнен");
                else { if ((addon.grants||AddonPermissions.expand(addon.permissions)).includes('oauth.status')) await auth('status'); else message.textContent=action==='authorize'?(globalThis.noctuneI18n?.t("ui.addonSettings.signedIn", {}) ?? "Вход выполнен"):(globalThis.noctuneI18n?.t("ui.addonSettings.localAccessRemoved", {}) ?? "Локальный доступ удалён"); window.addonEvents.emit('settings.oauth', { addonId: addon.id, provider, connected: action === 'authorize' }); }
            }
            const authGrants=addon.grants||AddonPermissions.expand(addon.permissions);
            if(authGrants.includes('oauth.authorize'))button((globalThis.noctuneI18n?.t("ui.addonSettings.signIn", {}) ?? "Войти"), () => auth('authorize'), controls, !addon.enabled);
            if(authGrants.includes('oauth.disconnect'))button((globalThis.noctuneI18n?.t("ui.addonSettings.signOut", {}) ?? "Выйти"), () => auth('disconnect'), controls, !addon.enabled);
            if (addon.enabled&&authGrants.includes('oauth.status')) await auth('status').catch(error => { message.textContent = error.message; });
            section.append(row);
        }
        card.append(section);
    }
    async function changed() {
        for (const candidate of updates.values()) api.discard(candidate.ticket).catch(() => {});
        updates.clear(); document.dispatchEvent(new Event('addons-changed')); await reload();
    }
    async function showReview(candidate) {
        if (!candidate) return;
        try {
            const installed = await api.openInstaller(candidate.ticket);
            if (installed) {
                await changed();
                status.textContent = candidate.state === 'update' ? (globalThis.noctuneI18n?.t("ui.addonSettings.extensionUpdated", {}) ?? "Расширение обновлено") : (globalThis.noctuneI18n?.t("ui.addonSettings.extensionInstalledEnableItOnItsCard", {}) ?? "Расширение установлено. Включите его в карточке.");
            } else {
                updates.delete(candidate.id);
                await reload();
                status.textContent = candidate.state === 'installed' ? (globalThis.noctuneI18n?.t("ui.addonSettings.thisExtensionVersionIsAlreadyInstalled", {}) ?? "Эта версия расширения уже установлена") : (globalThis.noctuneI18n?.t("addonStore.app.installationCanceled", {}) ?? "Установка отменена");
            }
        } catch (error) {
            updates.delete(candidate.id);
            await reload();
            throw error;
        }
    }
    async function check(addon, open = true) {
        status.textContent = (globalThis.noctuneI18n?.t("ui.addonSettings.checkingForUpdatesTo", {}) ?? "Проверяем обновление «") + addon.name + '»…';
        if (updates.has(addon.id)) await api.discard(updates.get(addon.id).ticket);
        updates.delete(addon.id);
        const result = await api.checkUpdate(addon.id);
        if (result.ticket) {
            updates.set(addon.id, result); await reload();
            if (open) { await showReview(result); return; }
            status.textContent = (globalThis.noctuneI18n?.t("ui.addonSettings.updateAvailableFor", {}) ?? "Доступно обновление «") + addon.name + '»';
        }
        else status.textContent = result.message;
        return result;
    }
    document.getElementById('addons-store').addEventListener('click', () => task(() => api.openStore({ theme: document.body.getAttribute('data-theme') === 'dark' ? 'dark' : 'light', accent: getComputedStyle(document.body).getPropertyValue('--accent-color').trim() })));
    api.onChanged(() => changed().catch(error => { status.textContent = error.message; }));
    document.getElementById('addons-link-toggle').addEventListener('click', event => {
        const control = event.currentTarget, form = document.getElementById('addons-url-form');
        form.hidden = !form.hidden;
        control.setAttribute('aria-expanded', String(!form.hidden));
        if (!form.hidden) document.getElementById('addons-url').focus();
    });
    document.getElementById('addons-import').addEventListener('click', () => task(async () => showReview(await api.prepareFile())));
    document.getElementById('addons-url-form').addEventListener('submit', event => {
        event.preventDefault(); task(async () => { status.textContent = (globalThis.noctuneI18n?.t("ui.addonSettings.downloadingPackage", {}) ?? "Загружаем пакет…"); await showReview(await api.prepareUrl(document.getElementById('addons-url').value.trim())); });
    });
    document.getElementById('addons-check-all').addEventListener('click', () => task(async () => {
        const eligible = addons.filter(addon => !addon.broken && addon.signed && (addon.update || addon.verifiedPublisher === 'Noctune'));
        if (!eligible.length) { status.textContent = (globalThis.noctuneI18n?.t("ui.addonSettings.noExtensionsWithOnlineUpdatesInstallANewVersionFromAFile", {}) ?? "Нет расширений с обновлениями по сети. Новую версию можно установить из файла."); return; }
        const failures = [];
        for (const addon of eligible) {
            try { const result=await check(addon,false); if (['unavailable','incompatible'].includes(result?.state)) failures.push(addon.name+': '+result.message); }
            catch (_) { failures.push(addon.name); }
        }
        await reload();
        status.textContent = (updates.size ? (globalThis.noctuneI18n?.t("ui.addonSettings.updatesAvailableSelectAnUpdateOnItsCard", {p0: (updates.size)}) ?? "Доступно обновлений: {p0}. Выберите обновление в карточке.".replace(/\{(p\d+)\}/g, (_, k) => ({p0: (updates.size)})[k] ?? "{"+k+"}")) : failures.length ? (globalThis.noctuneI18n?.t("ui.addonSettings.updateCheckPartiallyCompleted", {}) ?? "Проверка обновлений завершена не полностью.") : (globalThis.noctuneI18n?.t("ui.addonSettings.noNewUpdates", {}) ?? "Новых обновлений нет.")) + (failures.length ? (globalThis.noctuneI18n?.t("ui.addonSettings.couldNotCheck", {}) ?? " Не удалось проверить: ") + failures.join(', ') : '');
    }));
    document.addEventListener('addons-runtime-changed', updateRuntime);
    reload().catch(error => { status.textContent = error.message; });
})();
