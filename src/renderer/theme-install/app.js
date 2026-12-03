if (!window.packageRemoval) {
const install = document.getElementById('install');
const cancel = document.getElementById('cancel');
const status = document.getElementById('status');
let installState = 'install';
function applyInstallState(state) {
    installState = state;
    install.removeAttribute('data-i18n');
    install.className = state === 'install' ? 'primary' : state;
    install.textContent = state === 'incompatible' ? (globalThis.noctuneI18n?.t('addonStore.app.incompatible') ?? 'Несовместимо') : state === 'installed' ? (globalThis.noctuneI18n?.t("addonInstall.app.installed", {}) ?? "Установлено") : state === 'update' ? (globalThis.noctuneI18n?.t("addonStore.updatePackage", {}) ?? "Обновить") : (globalThis.noctuneI18n?.t("addonInstall.install", {}) ?? "Установить");
    install.disabled = state === 'installed' || state === 'incompatible';
}
cancel.addEventListener('click', () => themeInstaller.cancel());
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !cancel.disabled) themeInstaller.cancel(); });
themeInstaller.details().then(theme => {
    document.getElementById('name').removeAttribute('data-i18n');
    document.getElementById('name').textContent = theme.name;
    document.getElementById('description').textContent = theme.description || (globalThis.noctuneI18n?.t("themeInstall.app.noDescriptionProvided", {}) ?? "Описание не указано");
    const preview = document.getElementById('preview'); preview.src = theme.preview; preview.hidden = false;
    const metadata = document.getElementById('metadata');
    for (const [label, value] of [[(globalThis.noctuneI18n?.t("settings.about.author", {}) ?? "Автор"), theme.author || (globalThis.noctuneI18n?.t("themeInstall.app.notSpecified", {}) ?? "Не указан")], [(globalThis.noctuneI18n?.t("addonInstall.app.version", {}) ?? "Версия"), theme.version],
        [(globalThis.noctuneI18n?.t('themeInstall.app.minimumPlayerVersion') ?? 'Минимальная версия плеера'), theme.minNoctuneVersion || (globalThis.noctuneI18n?.t('themeInstall.app.minimumNotSpecified') ?? 'Не указана')],
        [(globalThis.noctuneI18n?.t("themeInstall.app.sceneSize", {}) ?? "Размер сцены"), `${theme.width} × ${theme.height}`],
        [(globalThis.noctuneI18n?.t("themeInstall.app.capabilities", {}) ?? "Возможности"), [theme.capabilities.motion && (globalThis.noctuneI18n?.t("themeInstall.app.animations", {}) ?? "Анимации"), theme.capabilities.visualizer !== 'none' && (globalThis.noctuneI18n?.t("settings.appearance.visualizer", {}) ?? "Визуализатор")].filter(Boolean).join(' · ') || (globalThis.noctuneI18n?.t("themeInstall.app.staticScene", {}) ?? "Статичная сцена")]]) {
        const term = document.createElement('dt'), detail = document.createElement('dd');
        term.textContent = label; detail.textContent = value; metadata.append(term, detail);
    }
    applyInstallState(theme.installation.state);
    if (theme.installation.state === 'incompatible') {
        status.textContent = globalThis.noctuneI18n?.t('themeInstall.app.incompatibleVersion', { minimum: theme.minNoctuneVersion, current: theme.compatibility.appVersion })
            ?? `Требуется Noctune ${theme.minNoctuneVersion} или новее. Текущая версия: ${theme.compatibility.appVersion}.`;
    }
}).catch(() => { status.textContent = (globalThis.noctuneI18n?.t("themeInstall.app.couldNotReadThemeData", {}) ?? "Не удалось прочитать данные темы"); });
install.addEventListener('click', async () => {
    if (install.disabled) return;
    install.disabled = cancel.disabled = true; install.textContent = (globalThis.noctuneI18n?.t("addonInstall.app.installing", {}) ?? "Установка…"); status.textContent = '';
    try {
        const result = await themeInstaller.install();
        if (!result.ok) throw new Error(result.error);
        if (result.installed) { applyInstallState('installed'); cancel.disabled = false; }
    } catch (error) {
        status.textContent = error.message || (globalThis.noctuneI18n?.t("themeInstall.app.couldNotInstallTheme", {}) ?? "Не удалось установить тему");
        cancel.disabled = false; applyInstallState(installState);
    }
});

}
