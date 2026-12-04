import {
  fieldLinkageRules,
  FormGridModel,
  FormItemModel,
  formAssignRules,
  InputFieldModel,
  linkageAssignField,
  linkageSetFieldProps,
} from '@nocobase/client-v2';
import { FlowEngine, FlowSettingsContextProvider } from '@nocobase/flow-engine';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  getAllStepGridItems,
  getOrderedStepGrids,
} from '../models/multiStepFormActions';
import { MultiStepCreateFormModel, MultiStepEditFormModel } from '../models/MultiStepFormModel';

function createMultiStepFormEngine(useClass: 'MultiStepCreateFormModel' | 'MultiStepEditFormModel') {
  const engine = new FlowEngine();
  engine.registerModels({
    MultiStepCreateFormModel,
    MultiStepEditFormModel,
    FormGridModel,
    FormItemModel,
    InputFieldModel,
  });
  engine.registerActions({
    linkageSetFieldProps,
    linkageAssignField,
    fieldLinkageRules,
    formAssignRules,
  });

  const formModel = engine.createModel({
    uid: 'multi-step-form-1',
    use: useClass,
    subModels: {
      grid: {
        uid: 'step-grid-0',
        use: 'FormGridModel',
        subModels: {
          items: [
            {
              uid: 'item-step1-name',
              use: 'FormItemModel',
              props: { label: 'Step 1 Name', name: 'name' },
              stepParams: { fieldSettings: { init: { fieldPath: 'name' } } },
              subModels: { field: { uid: 'field-step1-name', use: 'InputFieldModel' } },
            },
          ],
        },
      },
      step_1: {
        uid: 'step-grid-1',
        use: 'FormGridModel',
        subModels: {
          items: [
            {
              uid: 'item-step2-email',
              use: 'FormItemModel',
              props: { label: 'Step 2 Email', name: 'email' },
              stepParams: { fieldSettings: { init: { fieldPath: 'email' } } },
              subModels: { field: { uid: 'field-step2-email', use: 'InputFieldModel' } },
            },
          ],
        },
      },
      step_10: {
        uid: 'step-grid-10',
        use: 'FormGridModel',
        subModels: {
          items: [
            {
              uid: 'item-step10-notes',
              use: 'FormItemModel',
              props: { label: 'Step 10 Notes', name: 'notes' },
              stepParams: { fieldSettings: { init: { fieldPath: 'notes' } } },
              subModels: { field: { uid: 'field-step10-notes', use: 'InputFieldModel' } },
            },
          ],
        },
      },
      step_2: {
        uid: 'step-grid-2',
        use: 'FormGridModel',
        subModels: {
          items: [
            {
              uid: 'item-step3-phone',
              use: 'FormItemModel',
              props: { label: 'Step 3 Phone', name: 'phone' },
              stepParams: { fieldSettings: { init: { fieldPath: 'phone' } } },
              subModels: { field: { uid: 'field-step3-phone', use: 'InputFieldModel' } },
            },
          ],
        },
      },
    },
  });

  return { engine, formModel };
}

describe('MultiStepFormModel linkage rules across steps', () => {
  it('orders step grids numerically and collects items across all steps without mutating Step 1 grid', () => {
    const { formModel } = createMultiStepFormEngine('MultiStepCreateFormModel');

    const orderedGrids = getOrderedStepGrids(formModel);
    expect(orderedGrids.map((g) => g.uid)).toEqual([
      'step-grid-0',
      'step-grid-1',
      'step-grid-2',
      'step-grid-10',
    ]);

    const allItems = getAllStepGridItems(formModel);
    expect(allItems.map((m) => m.uid)).toEqual([
      'item-step1-name',
      'item-step2-email',
      'item-step3-phone',
      'item-step10-notes',
    ]);

    // Step 1's own subModels.items must stay scoped to Step 1 so rendering & serialization are unaffected
    const step1Grid = formModel.subModels.grid;
    expect(step1Grid.subModels.items.map((m) => m.uid)).toEqual(['item-step1-name']);
  });

  it('shows fields from all steps in Set field state selector for MultiStepCreateFormModel', async () => {
    const { formModel } = createMultiStepFormEngine('MultiStepCreateFormModel');
    const actionDef = formModel.getAction('linkageSetFieldProps');
    const Component = (actionDef?.uiSchema as Record<string, { 'x-component': React.ComponentType<any> }>)?.value?.[
      'x-component'
    ];

    expect(Component).toBeDefined();
    render(
      <FlowSettingsContextProvider value={formModel.context as any}>
        <Component value={{ fields: [] }} onChange={() => {}} />
      </FlowSettingsContextProvider>,
    );

    const comboboxes = screen.getAllByRole('combobox');
    fireEvent.mouseDown(comboboxes[0]);

    expect(await screen.findByText('Step 1 Name')).toBeTruthy();
    expect(await screen.findByText('Step 2 Email')).toBeTruthy();
    expect(await screen.findByText('Step 3 Phone')).toBeTruthy();
    expect(await screen.findByText('Step 10 Notes')).toBeTruthy();
  });

  it('applies Set field state handler to fields in Step 2 and Step 3 for MultiStepEditFormModel', async () => {
    const { formModel } = createMultiStepFormEngine('MultiStepEditFormModel');
    const actionDef = formModel.getAction('linkageSetFieldProps');
    const setProps = vi.fn();

    await actionDef?.handler(formModel.context, {
      value: {
        fields: ['item-step2-email', 'item-step3-phone'],
        state: 'disabled',
      },
      setProps,
    });

    expect(setProps).toHaveBeenCalledTimes(2);
    expect(setProps.mock.calls[0][0].uid).toBe('item-step2-email');
    expect(setProps.mock.calls[0][1]).toEqual({ disabled: true });
    expect(setProps.mock.calls[1][0].uid).toBe('item-step3-phone');
    expect(setProps.mock.calls[1][1]).toEqual({ disabled: true });
  });

  it('applies Field assignment handler to fields in later steps', async () => {
    const { formModel } = createMultiStepFormEngine('MultiStepCreateFormModel');
    const actionDef = formModel.getAction('linkageAssignField');
    const setProps = vi.fn();

    await actionDef?.handler(formModel.context, {
      value: [
        {
          key: 'rule-1',
          enable: true,
          targetPath: 'email',
          mode: 'assign',
          value: 'user@example.com',
        },
      ],
      setProps,
    });

    expect(setProps).toHaveBeenCalledTimes(1);
    expect(setProps.mock.calls[0][0].uid).toBe('item-step2-email');
    expect(setProps.mock.calls[0][1]).toEqual({ value: 'user@example.com' });
  });
});
