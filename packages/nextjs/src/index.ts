import type { ComponentType } from 'react';

import { GeoAction, type GeoActionProps } from 'paul-geo-analyzer/client';
import { geoLabels } from './client/geo-labels';

export type { GeoActionProps } from 'paul-geo-analyzer/client';
export type { GeoLabels } from './client/geo-labels';
export { geoLabels };

/** Same shape as a NodeHive smart action (ToolbarAction of @nodehive/nextjs) */
export type GeoSmartAction = {
  id: string;
  label: string;
  Component: ComponentType<Record<string, unknown>>;
  props: Record<string, unknown>;
};

/**
 * The GEO analysis as a smart action for the NodeHive editor toolbar. Safe to
 * call in a server component; all options are plain values.
 *
 *   actions={(defaults) =>
 *     insertAfter(defaults, 'backend-edit', geoSmartAction({
 *       editorLocale,
 *       contentVersion: entity?.data?.changed,
 *       published: entity?.data?.status !== false,
 *     }))
 *   }
 */
export function geoSmartAction(
  options: GeoActionProps & { id?: string; label?: string }
): GeoSmartAction {
  const { id = 'geo-analysis', label, ...props } = options;
  return {
    id,
    label: label ?? geoLabels(props.editorLocale).title,
    Component: GeoAction as ComponentType<Record<string, unknown>>,
    props,
  };
}
