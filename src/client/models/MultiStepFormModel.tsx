import { FormBlockContent } from '@nocobase/client-v2';
import {
  CreateFormModel,
  EditFormModel,
  FormGridModel,
} from '@nocobase/client';
import {
  DndProvider,
  DragHandler,
  Droppable,
  FlowModelRenderer,
  MemoFlowModelRenderer,
  MultiRecordResource,
} from '@nocobase/flow-engine';
import { Pagination, Space, Steps, Button, Input, Modal } from 'antd';
import { css } from '@emotion/css';
import React, { useState } from 'react';
import { tExpr as localTExpr } from '../locale';

// Shared styles for the Steps component
const stepsClassName = css`
  width: auto;
  flex-grow: 1;
  padding: 16px;
  > .ant-steps-item {
    padding: 12px 0;
    flex-shrink: 0;
    flex: 1;
  }
`;

// Shared action flow settings
const actionFlowSettings = { showBackground: false, showBorder: false, toolbarPosition: 'above' as const };
const actionExtraToolbarItems = [
  {
    key: 'drag-handler',
    component: DragHandler,
    sort: 1,
  },
];

export class MultiStepCreateFormModel extends CreateFormModel {
  constructor(options: any) {
    super(options);

    // Compatibility for existing blocks created before step_0 was renamed to grid
    if ((this.subModels as any).step_0 && !this.subModels.grid) {
      this.subModels.grid = (this.subModels as any).step_0;
    }

    // Intercept findSubModel to broadcast layout changes to all steps
    if (this.subModels.grid) {
      const originalFindSubModel = this.subModels.grid.findSubModel.bind(this.subModels.grid);
      this.subModels.grid.findSubModel = (uid: string | ((m: any) => boolean), callback?: any) => {
        if (uid === 'items' && typeof callback === 'function') {
          const grids = Object.values(this.subModels).filter((m) => m instanceof FormGridModel);
          let foundAny = false;
          grids.forEach((g: any) => {
            const result = g.findSubModel(uid, callback);
            if (result) foundAny = true;
          });
          return foundAny ? true : undefined;
        }
        return originalFindSubModel(uid, callback);
      };
    }
  }

  renderComponent() {
    const { colon, labelAlign, labelWidth, labelWrap, layout } = this.props;
    const isConfigMode = !!this.context.flowSettingsEnabled;
    const { heightMode, height } = this.decoratorProps;

    // We get all grid submodels. We assume they are named step_0, step_1, etc.
    const stepModels = Object.entries(this.subModels)
      .filter(([key, model]) => {
        const isGrid = model instanceof FormGridModel;
        if (!isGrid) return false;
        if (isConfigMode) return true;
        const items = model.subModels.items as any;
        return items && items.length > 0;
      })
      .sort(([keyA, modelA], [keyB, modelB]) => {
        // Try to sort by some index if possible, otherwise by key
        return keyA.localeCompare(keyB);
      })
      .map(([key, model]) => model);

    const [currentStep, setCurrentStep] = useState(0);
    const stepsCount = stepModels.length;

    const nextStep = async () => {
      await this.form.validateFields();
      setCurrentStep(currentStep === stepsCount - 1 ? currentStep : currentStep + 1);
    };

    const previousStep = async () => {
      setCurrentStep(currentStep === 0 ? 0 : currentStep - 1);
    };
    // Prepare items for Ant Design Steps component
    const stepItems = stepModels.map((model, index) => {
      const title = (model as any)._options.title || `Step ${index + 1}`;
      return {
        title: isConfigMode ? (
          <Input
            key={(model as any).uid}
            defaultValue={title}
            variant="borderless"
            style={{ padding: 0, margin: 0, backgroundColor: 'transparent', textAlign: 'center', minWidth: 60 }}
            onBlur={(e) => {
              if (title !== e.target.value) {
                (model as any)._options.title = e.target.value;
                (model as any).setTitle(e.target.value);
                (model as any).save();
              }
            }}
            onPressEnter={(e: any) => {
              if (title !== e.target.value) {
                (model as any)._options.title = e.target.value;
                (model as any).setTitle(e.target.value);
                (model as any).save();
              }
              e.target.blur();
            }}
          />
        ) : title
      };
    });

    const activeGridModel = stepModels[currentStep];

    const actionsContent = (
      <Space wrap>
        {currentStep > 0 && <Button
          onClick={previousStep}
        >
          {this.translate('Previous')}
        </Button>}
        {currentStep < stepsCount - 1 && (
          <Button type="primary" onClick={nextStep}>
            {this.translate('Next')}
          </Button>
        )}

        {/* Render standard configured actions (e.g. Submit) only on the last step, or if in config mode */}
        {(currentStep === stepsCount - 1 || isConfigMode) && (
          <DndProvider>
            <Space wrap>
              {this.mapSubModels('actions', (action) => {
                if (action.hidden && !isConfigMode) {
                  return;
                }
                return (
                  <Droppable model={action} key={action.uid}>
                    <MemoFlowModelRenderer
                      key={action.uid}
                      model={action}
                      showFlowSettings={this.context.flowSettingsEnabled ? actionFlowSettings : false}
                      extraToolbarItems={actionExtraToolbarItems}
                    />
                  </Droppable>
                );
              })}
              {this.renderConfigureActions()}
            </Space>
          </DndProvider>
        )}
      </Space>
    );

    return (
      <FormBlockContent
        model={this}
        gridModel={activeGridModel as any}
        layoutProps={{ colon, labelAlign, labelWidth, labelWrap, layout }}
        heightMode={heightMode}
        height={height}
        grid={
          <div>
            <Steps
              current={currentStep}
              items={stepItems}
              className={stepsClassName}
              onChange={isConfigMode ? setCurrentStep : undefined}
            />
            {isConfigMode && activeGridModel && (
              <div style={{ padding: '0 16px 16px', display: 'flex', gap: 16, alignItems: 'center' }}>

                <Button danger onClick={() => {
                  Modal.confirm({
                    title: this.translate('Delete Step'),
                    content: this.translate('Are you sure you want to delete this step?'),
                    onOk: async () => {
                      await (activeGridModel as any).destroy();
                      if (currentStep > 0) setCurrentStep(currentStep - 1);
                    }
                  });
                }}>
                  {this.translate('Delete Step')}
                </Button>
                <Button onClick={async () => {
                  const nextIndex = stepsCount;
                  const newGrid = this.setSubModel(`step_${nextIndex}`, {
                    use: 'FormGridModel',
                    title: `Step ${nextIndex + 1}`
                  });
                  await newGrid.save();
                  setCurrentStep(nextIndex);
                }}>
                  + Add Step
                </Button>
              </div>
            )}
            {activeGridModel && (
              <FlowModelRenderer model={activeGridModel as any} showFlowSettings={false} />
            )}
          </div>
        }
        actions={actionsContent}
      />
    );
  }
}

MultiStepCreateFormModel.define({
  label: localTExpr('Multi-step form (Add new)'),
  searchable: true,
  searchPlaceholder: localTExpr('Search'),
  createModelOptions: {
    use: 'MultiStepCreateFormModel',
    subModels: {
      grid: {
        use: 'FormGridModel',
        title: 'Step 1'
      },
    },
  },
  sort: 351, // After CreateFormModel (350)
});

export class MultiStepEditFormModel extends EditFormModel {
  constructor(options: any) {
    super(options);

    // Compatibility for existing blocks created before step_0 was renamed to grid
    if ((this.subModels as any).step_0 && !this.subModels.grid) {
      this.subModels.grid = (this.subModels as any).step_0;
    }

    // Intercept findSubModel to broadcast layout changes to all steps
    if (this.subModels.grid) {
      const originalFindSubModel = this.subModels.grid.findSubModel.bind(this.subModels.grid);
      this.subModels.grid.findSubModel = (uid: string | ((m: any) => boolean), callback?: any) => {
        if (uid === 'items' && typeof callback === 'function') {
          const grids = Object.values(this.subModels).filter((m) => m instanceof FormGridModel);
          let foundAny = false;
          grids.forEach((g: any) => {
            const result = g.findSubModel(uid, callback);
            if (result) foundAny = true;
          });
          return foundAny ? true : undefined;
        }
        return originalFindSubModel(uid, callback);
      };
    }
  }

  renderComponent() {
    const { colon, labelAlign, labelWidth, labelWrap, layout } = this.props;
    const isConfigMode = !!this.context.flowSettingsEnabled;
    const hasAvailableData = this.hasAvailableData();
    const disableRuntimeActions = !isConfigMode && !hasAvailableData;
    const { heightMode, height } = this.decoratorProps;

    const stepModels = Object.entries(this.subModels)
      .filter(([key, model]) => {
        if (!(model instanceof FormGridModel)) return false;
        if (isConfigMode) return true;
        const items = model.subModels.items as any;
        return items && items.length > 0;
      })
      .sort(([keyA, modelA], [keyB, modelB]) => {
        return keyA.localeCompare(keyB);
      })
      .map(([key, model]) => model);

    const [currentStep, setCurrentStep] = useState(0);
    const stepsCount = stepModels.length;

    const nextStep = async () => {
      await this.form.validateFields();
      setCurrentStep(currentStep === stepsCount - 1 ? currentStep : currentStep + 1);
    };

    const previousStep = async () => {
      setCurrentStep(currentStep === 0 ? 0 : currentStep - 1);
    };

    const stepItems = stepModels.map((model, index) => {
      const title = (model as any)._options.title || `Step ${index + 1}`;
      return {
        title: isConfigMode ? (
          <Input
            key={(model as any).uid}
            defaultValue={title}
            variant="borderless"
            style={{ padding: 0, margin: 0, backgroundColor: 'transparent', textAlign: 'center', minWidth: 60 }}
            onBlur={(e) => {
              if (title !== e.target.value) {
                (model as any)._options.title = e.target.value;
                (model as any).setTitle(e.target.value);
                (model as any).save();
              }
            }}
            onPressEnter={(e: any) => {
              if (title !== e.target.value) {
                (model as any)._options.title = e.target.value;
                (model as any).setTitle(e.target.value);
                (model as any).save();
              }
              e.target.blur();
            }}
          />
        ) : title
      };
    });

    const activeGridModel = stepModels[currentStep];

    const footer =
      !this.resource.loading && !hasAvailableData ? (
        <div
          style={{
            textAlign: 'center',
            marginTop: 16,
            color: this.context?.themeToken?.colorTextDescription,
          }}
        >
          {this.translate('No available data currently')}
        </div>
      ) : this.isMultiRecordResource() && this.resource.getMeta('count') > 1 ? (
        <div
          style={{
            textAlign: 'center',
            marginTop: 16,
          }}
        >
          <Pagination
            simple
            pageSize={1}
            showSizeChanger={false}
            defaultCurrent={(this.resource as MultiRecordResource).getPage()}
            total={(this.resource as MultiRecordResource).getTotalPage()}
            onChange={this.handlePageChange}
            style={{ display: 'inline-block' }}
          />
        </div>
      ) : null;

    const actionsContent = (
      <div style={disableRuntimeActions ? { pointerEvents: 'none', opacity: 0.45 } : undefined}>
        <Space wrap>
          {currentStep > 0 && <Button
            onClick={previousStep}
          >
            {this.translate('Previous')}
          </Button>}
          {currentStep < stepsCount - 1 && (
            <Button type="primary" onClick={nextStep}>
              {this.translate('Next')}
            </Button>
          )}

          {(currentStep === stepsCount - 1 || isConfigMode) && (
            <DndProvider>
              <Space wrap>
                {this.mapSubModels('actions', (action) => {
                  if (action.hidden && !isConfigMode) {
                    return;
                  }
                  return (
                    <Droppable model={action} key={action.uid}>
                      <MemoFlowModelRenderer
                        key={action.uid}
                        model={action}
                        showFlowSettings={this.context.flowSettingsEnabled ? actionFlowSettings : false}
                        extraToolbarItems={actionExtraToolbarItems}
                      />
                    </Droppable>
                  );
                })}
                {this.renderConfigureActions()}
              </Space>
            </DndProvider>
          )}
        </Space>
      </div>
    );

    return (
      <FormBlockContent
        model={this}
        gridModel={activeGridModel as any}
        layoutProps={{ colon, labelAlign, labelWidth, labelWrap, layout }}
        heightMode={heightMode}
        height={height}
        grid={
          <div>
            <Steps
              current={currentStep}
              items={stepItems}
              className={stepsClassName}
              onChange={isConfigMode ? setCurrentStep : undefined}
            />
            {isConfigMode && activeGridModel && (
              <div style={{ padding: '0 16px 16px', display: 'flex', gap: 16, alignItems: 'center' }}>
                <Button danger onClick={() => {
                  Modal.confirm({
                    title: this.translate('Delete Step'),
                    content: this.translate('Are you sure you want to delete this step?'),
                    onOk: async () => {
                      await (activeGridModel as any).destroy();
                      if (currentStep > 0) setCurrentStep(currentStep - 1);
                    }
                  });
                }}>
                  {this.translate('Delete Step')}
                </Button>
                <Button onClick={async () => {
                  const nextIndex = stepsCount;
                  const newGrid = this.setSubModel(`step_${nextIndex}`, {
                    use: 'FormGridModel',
                    title: `Step ${nextIndex + 1}`
                  });
                  await newGrid.save();
                  setCurrentStep(nextIndex);
                }}>
                  + Add Step
                </Button>
              </div>
            )}
            {activeGridModel && (
              <FlowModelRenderer model={activeGridModel as any} showFlowSettings={false} />
            )}
          </div>
        }
        actions={actionsContent}
        footer={footer}
      />
    );
  }
}

MultiStepEditFormModel.define({
  label: localTExpr('Multi-step form (Edit)'),
  searchable: true,
  searchPlaceholder: localTExpr('Search'),
  createModelOptions: {
    use: 'MultiStepEditFormModel',
    subModels: {
      grid: {
        use: 'FormGridModel',
        title: 'Step 1'
      },
    },
  },
  sort: 341, // After EditFormModel (340)
});


