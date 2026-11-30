# Публикация дополнений

Исходники, сборка, подпись и публикация тем и расширений находятся в
[NoctuneStore](https://github.com/PleaseSuffer/NoctuneStore).
[Порядок публикации и обновления версий](https://github.com/PleaseSuffer/NoctuneStore/blob/main/docs/extensions-publishing.md),
[правила подачи заявок](https://github.com/PleaseSuffer/NoctuneStore/blob/main/CONTRIBUTING.md)
и проверки опубликованных файлов поддерживаются в этом репозитории.

В NoctunePlayer остаются реализация SDK, валидаторы, установщики, примеры,
схема manifest, декларации типов и проверки поведения клиента. Установленные
пакеты и настройки пользователя не зависят от наличия авторских исходников.

## Примеры и локальная упаковка

Учебные расширения находятся в `addons/examples/`, тема Scene API v2 — в
`themes/examples/api-v2/`. Эти исходники входят в репозиторий, а собранные
контейнеры создаются локально:

```sh
node scripts/pack-addon.cjs addons/examples/track-info /tmp/track-info.noctaddon
node scripts/pack-scene-theme.cjs themes/examples/api-v2 themes/packages/api-v2-demo.noctheme
```

Для собственного издателя сохраняются `scripts/create-addon-key.cjs`,
`scripts/pack-addon.cjs` и `scripts/create-addon-release.cjs`.
Закрытый ключ должен находиться вне репозитория и пакета.
[Формат расширений и подпись](extensions-api-v1.md#упаковка-и-подпись).

## Поддержка выпущенных клиентов

`addons/catalog/`, `addons/distribution/` и `addons/previews/` сохраняют
прежние пути и байты. Ранее выпущенные клиенты используют эти GitHub Raw URL;
изменение адресов или содержимого нарушит установку и проверку подписей.
Публичные идентичности издателя остаются в `addons/official/publisher*.json`.
Новые публикации выполняются в NoctuneStore.

Клиент получает актуальные каталоги из NoctuneStore. Встроенные снимки
находятся в `resources/catalogs/` и обновляются командой:

```sh
node scripts/sync-store-catalogs.cjs
```

[Загрузка, доверие и совместимость магазина](addon-store.md).

## Локальные авторские копии

Каталоги `addons/official/noctune-*/`, `addons/community/`, `themes/official/`,
`themes/community/` и `themes/packages/` могут оставаться на компьютере
разработчика, но исключены из Git и установщика. Они не нужны для запуска
и проверок чистой копии NoctunePlayer. Старые локальные инструменты публикации
и проверки самих дополнений тоже исключены из Git.
