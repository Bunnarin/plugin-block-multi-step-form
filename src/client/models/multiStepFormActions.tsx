import type { ISchema } from '@formily/json-schema';
import { FormGridModel } from '@nocobase/client';
import {
  ActionDefinition,
  ActionScene,
  defineAction,
  FlowContext,
  FlowContextProvider,
  FlowModel,
  tExpr,
  useFlowContext,
} from '@nocobase/flow-engine';
import React, { useEffect, useRef } from 'react';

interface StepSortKey {
  order: number;
  key: string;
}

function getStepSortKey(key: string): StepSortKey {
  if (key === 'grid' || key === 'step_0') {
    return { order: 0, key };
  }
  const match = /^step_(\d+)$/.exec(key);
  if (match) {
    return { order: Number(match[1]), key };
  }
  return { order: Number.MAX_SAFE_INTEGER, key };
}

/**
 * Returns all FormGridModel steps on a multi-step form sorted in display order.
 */
export function getOrderedStepGrids(formModel: FlowModel | undefined, includeEmpty = true): FormGridModel[] {
  if (!formModel?.subModels) {
    return [];
  }

  return Object.entries(formModel.subModels)
    .filter(([, model]) => {
      if (!(model instanceof FormGridModel)) {
        return false;
      }
      if (includeEmpty) {
        return true;
      }
      const items = model.subModels?.items;
      return Array.isArray(items) && items.length > 0;
    })
    .sort(([keyA], [keyB]) => {
      const rankA = getStepSortKey(keyA);
      const rankB = getStepSortKey(keyB);
      return rankA.order - rankB.order || keyA.localeCompare(keyB);
    })
    .map(([, model]) => model as FormGridModel);
}

/**
 * Collects field item models across every step grid of a multi-step form.
 */
export function getAllStepGridItems(formModel: FlowModel | undefined): FlowModel[] {
  return getOrderedStepGrids(formModel, true).flatMap((grid) => {
    const items = grid.subModels?.items;
    return Array.isArray(items) ? items : [];
  });
}

function bindMethodIfFunction<T extends object>(target: T, value: unknown): unknown {
  return typeof value === 'function' ? value.bind(target) : value;
}

/**
 * Wraps a FlowContext so callers reading `ctx.model.subModels.grid.subModels.items` see items from all steps
 * without mutating Step 1's actual FormGridModel (which would corrupt step rendering and serialization).
 */
export function createAllStepsFlowContext<TCtx extends FlowContext>(ctx: TCtx): TCtx {
  const realModel = ctx?.model;
  if (!realModel) {
    return ctx;
  }

  const realSubModels = (realModel.subModels || {}) as Record<string, unknown>;
  const realGrid = realSubModels.grid as FlowModel | undefined;

  const proxiedGridSubModels = realGrid?.subModels
    ? new Proxy(realGrid.subModels as Record<string, unknown>, {
        get(target, prop) {
          if (prop === 'items') {
            return getAllStepGridItems(realModel);
          }
          return bindMethodIfFunction(target, Reflect.get(target, prop, target));
        },
      })
    : { items: getAllStepGridItems(realModel) };

  const proxiedGrid = realGrid
    ? new Proxy(realGrid, {
        get(target, prop) {
          if (prop === 'subModels') {
            return proxiedGridSubModels;
          }
          return bindMethodIfFunction(target, Reflect.get(target, prop, target));
        },
      })
    : { subModels: proxiedGridSubModels };

  const proxiedModelSubModels = new Proxy(realSubModels, {
    get(target, prop) {
      if (prop === 'grid') {
        return proxiedGrid;
      }
      return bindMethodIfFunction(target, Reflect.get(target, prop, target));
    },
  });

  const proxiedModel = new Proxy(realModel, {
    get(target, prop) {
      if (prop === 'subModels') {
        return proxiedModelSubModels;
      }
      return bindMethodIfFunction(target, Reflect.get(target, prop, target));
    },
  });

  return new Proxy(ctx, {
    get(target, prop) {
      if (prop === 'model') {
        return proxiedModel;
      }
      return bindMethodIfFunction(target, Reflect.get(target, prop, target));
    },
  });
}

function createAllStepsActionWrapper(options: {
  actionName: string;
  valueType: 'object' | 'array';
  title: string;
  scene?: ActionScene | ActionScene[];
  sort?: number;
  uiMode?: ActionDefinition['uiMode'];
  useRawParams?: boolean;
  defaultParams?: ActionDefinition['defaultParams'];
}): ActionDefinition {
  const { actionName, valueType, title, scene, sort, uiMode, useRawParams, defaultParams } = options;

  const MultiStepActionComponent: React.FC<Record<string, unknown>> = (props) => {
    const ctx = useFlowContext();
    const proxiedCtx = React.useMemo(() => createAllStepsFlowContext(ctx), [ctx]);
    const baseAction = ctx.model?.flowEngine?.getAction(actionName);
    const baseUiSchema = baseAction?.uiSchema as Record<string, ISchema> | undefined;
    const BaseComponent = baseUiSchema?.value?.['x-component'] as
      | React.ComponentType<Record<string, unknown>>
      | undefined;

    if (!BaseComponent) {
      return null;
    }

    return (
      <FlowContextProvider context={proxiedCtx}>
        <BaseComponent {...props} />
      </FlowContextProvider>
    );
  };

  return defineAction({
    name: actionName,
    title,
    scene,
    sort,
    uiMode,
    useRawParams,
    defaultParams,
    uiSchema: {
      value: {
        type: valueType,
        'x-component': MultiStepActionComponent,
      },
    },
    handler(ctx, params) {
      const baseAction = ctx.model?.flowEngine?.getAction(actionName);
      if (!baseAction?.handler) {
        return;
      }
      return baseAction.handler(createAllStepsFlowContext(ctx), params);
    },
  });
}

/**
 * Registers form-level action overrides on a multi-step form model class so field state linkage,
 * field assignment, and form field value settings see fields across all steps.
 */
export function registerMultiStepFormActions(ModelClass: Pick<typeof FlowModel, 'registerAction'>): void {
  ModelClass.registerAction(
    createAllStepsActionWrapper({
      actionName: 'linkageSetFieldProps',
      valueType: 'object',
      title: tExpr('Set field state'),
      scene: ActionScene.FIELD_LINKAGE_RULES,
      sort: 100,
    }),
  );

  ModelClass.registerAction(
    createAllStepsActionWrapper({
      actionName: 'linkageAssignField',
      valueType: 'array',
      title: tExpr('Field assignment'),
      scene: ActionScene.FIELD_LINKAGE_RULES,
      sort: 200,
    }),
  );

  ModelClass.registerAction(
    createAllStepsActionWrapper({
      actionName: 'formAssignRules',
      valueType: 'array',
      title: tExpr('Field values'),
      uiMode: 'embed',
      useRawParams: true,
      defaultParams: { value: [] },
    }),
  );
}

/**
 * Re-applies form linkage rules after switching steps so newly mounted step grids preserve
 * linkage-controlled states (disabled, required, hidden, options) after their beforeRender runs.
 */
export function useReapplyLinkageOnStepChange(
  model: FlowModel & { form?: { getFieldsValue?: (all?: boolean) => unknown } },
  currentStep: number,
): void {
  const prevStepRef = useRef(currentStep);

  useEffect(() => {
    if (prevStepRef.current === currentStep) {
      return;
    }
    prevStepRef.current = currentStep;
    const timer = setTimeout(() => {
      model
        .applyFlow('eventSettings', {
          changedValues: {},
          allValues: model.form?.getFieldsValue?.(true),
        })
        .catch((error: unknown) => {
          console.warn('[MultiStepFormModel] Failed to re-apply linkage rules on step change:', error);
        });
    }, 100);
    return () => clearTimeout(timer);
  }, [model, currentStep]);
}
