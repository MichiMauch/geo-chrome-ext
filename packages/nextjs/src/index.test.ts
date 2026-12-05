import { expect, it } from 'vitest';

import GeoAction from './client/geo-action';
import { geoSmartAction } from './index';

it('builds a smart action with the title in the editor language', () => {
  const action = geoSmartAction({ editorLocale: 'fr', contentVersion: '2026-11-25', published: false });
  expect(action).toEqual({
    id: 'geo-analysis',
    label: 'Visibilité IA',
    Component: GeoAction,
    props: { editorLocale: 'fr', contentVersion: '2026-11-25', published: false },
  });
});

it('falls back to German and takes an own id, label and probe route', () => {
  const action = geoSmartAction({ editorLocale: 'rm', id: 'geo', label: 'GEO', probeEndpoint: '/api/x' });
  expect(action.id).toBe('geo');
  expect(action.label).toBe('GEO');
  expect(action.props).toEqual({ editorLocale: 'rm', probeEndpoint: '/api/x' });
  expect(geoSmartAction({ editorLocale: 'rm' }).label).toBe('KI-Sichtbarkeit');
});
