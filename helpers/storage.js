import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.File.prototype, 'query_info_async');
Gio._promisify(Gio.File.prototype, 'query_filesystem_info_async');

export function normalizeStoragePath(path) {
    path = path.trim();
    return GLib.path_is_absolute(path) ? GLib.canonicalize_filename(path, null) : null;
}

export function storagePaths(settings) {
    return [...new Set(settings.get_strv('storage-paths').map(normalizeStoragePath).filter(Boolean))];
}

export async function readStorageCapacity(path, cancellable) {
    const file = Gio.File.new_for_path(path);
    try {
        const info = await file.query_info_async('standard::type,unix::is-mountpoint',
            Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable);
        if (info.get_file_type() !== Gio.FileType.DIRECTORY ||
            (path === '/data' && !info.get_attribute_boolean('unix::is-mountpoint')))
            return null;

        const result = await file.query_filesystem_info_async('filesystem::size,filesystem::free,filesystem::used',
            GLib.PRIORITY_DEFAULT, cancellable);
        const read = name => result.has_attribute(`filesystem::${name}`) ? result.get_attribute_uint64(`filesystem::${name}`) : null;
        return {total: read('size'), free: read('free'), used: read('used')};
    } catch {
        return null;
    }
}

export function migrateStorageSettings(settings) {
    if (settings.get_user_value('storage-paths') !== null)
        return;

    const primary = settings.get_boolean('show-storage');
    const secondary = settings.get_boolean('show-storage2');
    const paths = [];
    if (primary || !secondary)
        paths.push(normalizeStoragePath(settings.get_string('storage-path')) ?? '/');
    if (secondary)
        paths.push(normalizeStoragePath(settings.get_string('storage2-path')) ?? '/data');

    if (secondary && !primary)
        settings.set_int('storage-measurement', settings.get_int('storage2-measurement'));
    const pins = settings.get_strv('hot-sensors').flatMap(key => {
        if (key.startsWith('_storage2_'))
            return secondary ? [key.replace(/^_storage2_/, '_storage_')] : [];
        if (key.startsWith('_storage_') && !primary)
            return [];
        return [key];
    });
    settings.set_strv('hot-sensors', pins.length ? [...new Set(pins)] : ['_default_icon_']);
    settings.set_boolean('show-storage', primary || secondary);
    settings.set_strv('storage-paths', [...new Set(paths)]);
}
