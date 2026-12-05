import { beforeEach, expect, it, vi } from 'vitest';

const render = vi.fn();
vi.mock('./render', () => ({ render }));

const { loadGeoWhen, mountGeo } = await import('./index');

const options = { editorLocale: 'de' };

beforeEach(() => {
  render.mockReset();
  render.mockReturnValue(() => {});
});

it('mounts only when the check passes', async () => {
  expect(await loadGeoWhen(() => false, options)).toBeNull();
  expect(await loadGeoWhen(async () => false, options)).toBeNull();
  expect(render).not.toHaveBeenCalled();

  const unmount = await loadGeoWhen(async () => true, options);
  expect(typeof unmount).toBe('function');
  expect(render).toHaveBeenCalledWith(options);
});

it('treats a failing check as not allowed', async () => {
  expect(await loadGeoWhen(() => Promise.reject(new Error('offline')), options)).toBeNull();
  // Only a real true opens the door
  expect(await loadGeoWhen(() => 'yes' as unknown as boolean, options)).toBeNull();
  expect(render).not.toHaveBeenCalled();
});

it('mountGeo renders right away', async () => {
  await mountGeo({ ...options, variant: 'toolbar' });
  expect(render).toHaveBeenCalledWith({ ...options, variant: 'toolbar' });
});
