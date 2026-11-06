import { t } from '../util/i18n';
import { scheduleUpdate } from '../util/schedule-update';
import { motion } from '../theme/tokens';

export class HandleGlobalKeyStrokes{

    private ViewStateService;
    private ModalService;
    private HierarchyManipulationService;
    private HierarchyLayoutService;
    private SoundHandlerService;
    private ConfigProviderService;
    private DataSourceService;
    private HistoryService;
    private LevelService;
    private DataService;
    private LinkService;
    private AnagestService;
    private DbObjLoadSaveService;
    private BrowserDetectorService;
    private _cleanup: (() => void) | null = null;

    dispose() {
        if (this._cleanup) this._cleanup();
    }

    initDeps(deps: {
        ViewStateService: any; ModalService: any; HierarchyManipulationService: any;
        HierarchyLayoutService: any;
        SoundHandlerService: any; ConfigProviderService: any; HistoryService: any;
        LevelService: any; DataService: any; LinkService: any;
        AnagestService: any; DbObjLoadSaveService: any; BrowserDetectorService: any;
        DataSourceService?: any;
    }) {
        Object.assign(this, deps);
    }
    /**
     * function called by artic.component that sets up keyboard bindings
     * to document
     */
    public bindGlobalKeys (){
        // Remove any previous bindings first to prevent accumulation on re-init
        this.dispose();

        this._onKeyUp = (e: KeyboardEvent) => {
            var code = (e.keyCode ? e.keyCode : e.which);
            if (this.ViewStateService.isEditing() && !this.ViewStateService.getcursorInTextField()) {
                this.applyKeyCodeUp(code);
            }
            // Commit pending SSFF correction changes when Shift or Alt is released
            if (typeof this.ConfigProviderService.vals?.keyMappings !== 'undefined') {
                if (code === this.ConfigProviderService.vals.keyMappings.shift || code === this.ConfigProviderService.vals.keyMappings.alt) {
                    this.HistoryService.addCurChangeObjToUndoStack();
                    scheduleUpdate();
                }
            }
        };

        this._onKeyDown = (e: KeyboardEvent) => {
            var code = (e.keyCode ? e.keyCode : e.which);
            // Handle special keys + Enter (13) via keydown since keypress is deprecated
            // and unreliable for non-printable keys in modern browsers
            if (code === 8 || code === 9 || code === 13 || code === 27 || code === 37 || code === 38 || code === 39 || code === 40 || code === 32) {
                this.applyKeyCode(code, e);
            }
        };

        this._onKeyPress = (e: KeyboardEvent) => {
            var code = (e.keyCode ? e.keyCode : e.which);
            // Skip Enter (13) since it's now handled by keydown
            if (code !== 13) {
                this.applyKeyCode(code, e);
            }
        };

        document.addEventListener('keyup', this._onKeyUp);
        document.addEventListener('keydown', this._onKeyDown);
        document.addEventListener('keypress', this._onKeyPress);

        this._cleanup = () => {
            document.removeEventListener('keyup', this._onKeyUp);
            document.removeEventListener('keydown', this._onKeyDown);
            document.removeEventListener('keypress', this._onKeyPress);
        };
    }

    private applyKeyCodeUp (code) {
        scheduleUpdate(() => {
            if (code !== this.ConfigProviderService.vals.keyMappings.esc && code !== this.ConfigProviderService.vals.keyMappings.createNewItemAtSelection) {
                this.revalidateEditArea();
            }
        });
    };

    /**
     * Validate the open label editor ('.' + lasteditArea) against the attribute's legalLabels:
     * sets savingAllowed and the is-valid / is-invalid classes. Runs on keyup while editing;
     * also called after programmatic value changes (symbol palette, converters) that fire no keyup.
     */
    public revalidateEditArea () {
        var domElement = document.querySelector('.' + this.LevelService.getlasteditArea()) as HTMLTextAreaElement | null;
        var str = domElement ? domElement.value : '';
        this.ViewStateService.setSavingAllowed(true);
        var curAttrIndex = this.ViewStateService.getCurAttrIndex(this.ViewStateService.getcurClickLevelName());
        var lvlDefs = this.ConfigProviderService.getLevelDefinition(this.ViewStateService.getcurClickLevelName());
        var definitions = {} as any;
        if (lvlDefs.attributeDefinitions !== undefined && lvlDefs.attributeDefinitions.length > 0) {
            definitions = this.ConfigProviderService.getLevelDefinition(this.ViewStateService.getcurClickLevelName()).attributeDefinitions[curAttrIndex];
        }
        if (definitions.legalLabels !== undefined && str.length > 0) {
            if (definitions.legalLabels.indexOf(str) < 0) {
                this.ViewStateService.setSavingAllowed(false);
            }
        }
        if (domElement) {
            // Colours come from .is-valid / .is-invalid (styles/ui.scss)
            const allowed = this.ViewStateService.isSavingAllowed();
            domElement.classList.toggle('is-valid', allowed);
            domElement.classList.toggle('is-invalid', !allowed);
        }
    };

    /**
     * Shortcuts are suspended while a menu is open, and Enter/Space on a focused
     * button, link or menu item belongs to that control (it activates natively).
     * Text fields are not listed on purpose: the label editor relies on Enter.
     */
    private isSuspended(code, e): boolean {
        if (this.ViewStateService.menuOpen) return true;
        if ((code === 13 || code === 32) && typeof Element !== 'undefined' && e?.target instanceof Element) {
            return e.target.closest('button, a[href], [role="menu"], [role^="menuitem"]') !== null;
        }
        return false;
    }

    private applyKeyCode (code, e) {
        if (this.isSuspended(code, e)) return;
        scheduleUpdate(() => {
            if (this.ConfigProviderService.vals.main.catchMouseForKeyBinding) {
                if (!this.ViewStateService.mouseInEmuWebApp) {
                    return;
                }
            }
            this.ViewStateService.setlastKeyCode(code);

            if (this.ViewStateService.hierarchyState.isShown() && this.ViewStateService.hierarchyState !== undefined) {
                if (this.ViewStateService.hierarchyState.getInputFocus()) {
                    this.handleHierarchyEditKeys(code, e);
                } else {
                    this.handleHierarchyNavKeys(code, e);
                }
            } else if (this.ViewStateService.isEditing()) {
                this.handleEditingKeys(code, e);
            } else if (this.ViewStateService.getcursorInTextField() === false) {
                this.handleMainKeys(code, e);
            }
        });
    };

    // =============================================
    // Context: Hierarchy modal — text editing focus
    // =============================================

    private handleHierarchyEditKeys(code, e) {
        const km = this.ConfigProviderService.vals.keyMappings;
        const actionMap = this.createHierarchyEditActionMap();
        const action = actionMap[code];
        if (action) action();
    }

    /**
     * Action map for hierarchy edit mode key bindings
     */
    private createHierarchyEditActionMap() {
        const km = this.ConfigProviderService.vals.keyMappings;
        return {
            [km.hierarchyCommitEdit]: () => this.commitHierarchyEdit(),
            [km.hierarchyCancelEdit]: () => this.cancelHierarchyEdit()
        };
    }

    /**
     * Commit edited label in hierarchy context menu
     */
    private commitHierarchyEdit() {
        const elementID = this.ViewStateService.hierarchyState.getContextMenuID();
        const element = this.LevelService.getItemByID(elementID);
        const levelName = this.LevelService.getLevelName(elementID);
        const attrIndex = this.ViewStateService.getCurAttrIndex(levelName);
        const legalLabels = this.ConfigProviderService.getLevelDefinition(levelName).attributeDefinitions[attrIndex].legalLabels;
        const newValue = this.ViewStateService.hierarchyState.getEditValue();
        let oldValue = '';

        if (element.labels[attrIndex] !== undefined) {
            oldValue = element.labels[attrIndex].value;
        }

        if (newValue !== undefined && newValue !== oldValue) {
            if (legalLabels === undefined || (newValue.length > 0 && legalLabels.indexOf(newValue) >= 0)) {
                this.LevelService.renameLabel(levelName, elementID, attrIndex, newValue);
                this.HistoryService.addObjToUndoStack({
                    'type': 'ANNOT',
                    'action': 'RENAMELABEL',
                    'name': levelName,
                    'id': elementID,
                    'attrIndex': attrIndex,
                    'oldValue': oldValue,
                    'newValue': newValue
                });
                this.ViewStateService.hierarchyState.closeContextMenu();
            }
        } else {
            this.ViewStateService.hierarchyState.closeContextMenu();
        }
    }

    /**
     * Cancel label editing in hierarchy context menu
     */
    private cancelHierarchyEdit() {
        this.ViewStateService.hierarchyState.closeContextMenu();
    }

    // =============================================
    // Context: Hierarchy modal — navigation
    // =============================================

    private handleHierarchyNavKeys(code, e) {
        const km = this.ConfigProviderService.vals.keyMappings;
        const actionMap = this.createHierarchyNavActionMap();
        const action = actionMap[code];
        if (action) action(e);
    }

    /**
     * Action map for hierarchy navigation mode key bindings
     */
    private createHierarchyNavActionMap() {
        const km = this.ConfigProviderService.vals.keyMappings;
        return {
            [km.hierarchyDeleteLink]: (e) => { e.preventDefault(); this.deleteHierarchyLink(); },
            [km.hierarchyPlayback]: (e) => { e.preventDefault(); this.toggleHierarchyPlayback(); },
            [km.hierarchyRotate]: () => this.toggleHierarchyRotation(),
            [km.hierarchyDeleteItem]: () => this.deleteHierarchyItem(),
            [km.hierarchyAddItemBefore]: () => this.addHierarchyItemBefore(),
            [km.hierarchyAddItemAfter]: () => this.addHierarchyItemAfter(),
            [km.levelUp]: () => this.navigateLevelUp(),
            [km.levelDown]: () => this.navigateLevelDown(),
            [km.undo]: () => this.HistoryService.undo(),
            [km.redo]: () => this.HistoryService.redo(),
            [km.esc]: (e) => { if (!e.shiftKey) this.ModalService.close(); },
            [km.showHierarchy]: (e) => { if (!e.shiftKey) this.ModalService.close(); }
        };
    }

    private deleteHierarchyLink() {
        const pos = this.LinkService.deleteLink(
            this.ViewStateService.hierarchyState.selectedLinkFromID,
            this.ViewStateService.hierarchyState.selectedLinkToID
        );
        if (pos !== -1) {
            this.HistoryService.addObjToUndoStack({
                type: 'HIERARCHY',
                action: 'DELETELINK',
                fromID: this.ViewStateService.hierarchyState.selectedLinkFromID,
                toID: this.ViewStateService.hierarchyState.selectedLinkToID,
                position: pos
            });
        }
    }

    private toggleHierarchyPlayback() {
        this.ViewStateService.hierarchyState.playing += 1;
    }

    private toggleHierarchyRotation() {
        this.ViewStateService.hierarchyState.toggleRotation();
    }

    private deleteHierarchyItem() {
        const result = this.LevelService.deleteItemWithLinks(
            this.ViewStateService.hierarchyState.selectedItemID
        );
        if (result.item !== undefined) {
            this.HistoryService.addObjToUndoStack({
                type: 'HIERARCHY',
                action: 'DELETEITEM',
                item: result.item,
                levelName: result.levelName,
                position: result.position,
                deletedLinks: result.deletedLinks
            });
        }
    }

    private addHierarchyItemBefore() {
        const newID = this.LevelService.addItem(
            this.ViewStateService.hierarchyState.selectedItemID, true
        );
        if (newID !== -1) {
            this.HistoryService.addObjToUndoStack({
                type: 'HIERARCHY',
                action: 'ADDITEM',
                newID: newID,
                neighborID: this.ViewStateService.hierarchyState.selectedItemID,
                before: true
            });
        }
    }

    private addHierarchyItemAfter() {
        const newID = this.LevelService.addItem(
            this.ViewStateService.hierarchyState.selectedItemID, false
        );
        if (newID !== -1) {
            this.HistoryService.addObjToUndoStack({
                type: 'HIERARCHY',
                action: 'ADDITEM',
                newID: newID,
                neighborID: this.ViewStateService.hierarchyState.selectedItemID,
                before: false
            });
        }
    }

    private navigateLevelUp() {
        if (this.ViewStateService.hierarchyState.curPathIdx >= 1) {
            this.ViewStateService.hierarchyState.curPathIdx -= 1;
        }
    }

    private navigateLevelDown() {
        if (this.ViewStateService.hierarchyState.curPathIdx < this.ViewStateService.hierarchyState.curNrOfPaths - 1) {
            this.ViewStateService.hierarchyState.curPathIdx += 1;
        }
    }

    // =============================================
    // Context: Editing mode (label text input)
    // =============================================

    private handleEditingKeys(code, e) {
        var km = this.ConfigProviderService.vals.keyMappings;

        var actionMap = this.createEditingActionMap(km, e);
        var action = actionMap[code];
        if (action) action();

        // playback while editing (alt+key)
        if (e.altKey) this.dispatchPlaybackAction(code, km, e);
    }

    private createEditingActionMap(km, e) {
        return {
            [km.createNewItemAtSelection]: () => this.handleEditCommitOrReject(e),
            [km.esc]: () => {
                this.LevelService.deleteEditArea();
                this.ViewStateService.setEditing(false);
            }
        };
    }

    private handleEditCommitOrReject(e) {
        var domElement = document.querySelector('.' + this.LevelService.getlasteditArea()) as HTMLTextAreaElement | null;
        var levelName = this.ViewStateService.getcurClickLevelName();
        var attrIndex = this.ViewStateService.getCurAttrIndex(levelName);

        if (!this.ViewStateService.isSavingAllowed()) {
            var definitions = this.ConfigProviderService.getLevelDefinition(levelName).attributeDefinitions[attrIndex].legalLabels;
            e.preventDefault();
            e.stopPropagation();
            this.LevelService.deleteEditArea();
            this.ViewStateService.setEditing(false);
            this.ModalService.open('views/error.html', t('msg.illegalChars') + JSON.stringify(definitions) + '"');
            return;
        }

        var editingElement = this.LevelService.getItemFromLevelById(levelName, this.LevelService.getlastID());
        var oldValue = '';
        if (editingElement.labels[attrIndex] !== undefined) {
            oldValue = editingElement.labels[attrIndex].value;
        }
        var newValue = this.ConfigProviderService.vals.restrictions.useLargeTextInputField
            ? this.ViewStateService.largeTextFieldInputFieldCurLabel
            : (domElement ? domElement.value : '');

        this.LevelService.renameLabel(levelName, this.LevelService.getlastID(), attrIndex, newValue);
        this.HistoryService.addObjToUndoStack({
            'type': 'ANNOT',
            'action': 'RENAMELABEL',
            'name': levelName,
            'id': this.LevelService.getlastID(),
            'attrIndex': attrIndex,
            'oldValue': oldValue,
            'newValue': newValue
        });
        this.LevelService.deleteEditArea();
        this.ViewStateService.setEditing(false);
        this.ViewStateService.setcurClickItem(this.LevelService.getItemFromLevelById(levelName, this.LevelService.getlastID()));
    }

    // =============================================
    // Context: Main annotation interface
    // =============================================

    private handleMainKeys(code, e) {
        var km = this.ConfigProviderService.vals.keyMappings;

        this.LevelService.deleteEditArea();

        // Dispatch grouped action maps
        this.dispatchZoomAction(code, km);
        this.dispatchPlaybackAction(code, km, e);
        this.dispatchCorrectionToolAction(code, km);
        this.dispatchExpandShrinkAction(code, km);

        // Main action map — key code → handler
        var actionMap = this.createMainActionMap(km, e, code);
        var action = actionMap[code];
        if (action) action();

        // Perspective switching (Shift+Digit1-9) — special case, not keyCode-based
        // Check both native event and AngularJS-style originalEvent wrapper
        var eventCode = e.code || (e.originalEvent && e.originalEvent.code);
        if (e.shiftKey && eventCode) {
            var digitMatch = eventCode.match(/^Digit(\d)$/);
            if (digitMatch) {
                this.ViewStateService.switchPerspective(parseInt(digitMatch[1], 10) - 1, this.ConfigProviderService.vals.perspectives);
            }
        }

        if (!e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            e.stopPropagation();
        }
    }

    private createMainActionMap(km, e, code) {
        var perspectiveOrder = this.ConfigProviderService.vals.perspectives[this.ViewStateService.curPerspectiveIdx].levelCanvases.order;
        return {
            [km.esc]: () => {
                if (this.ViewStateService.curState.permittedActions.length === 0 && !this.ModalService.force) {
                    this.ModalService.close();
                }
            },
            [km.showHierarchy]: () => {
                if (!this.ConfigProviderService.vals.activeButtons.showHierarchy) return;
                if (this.ViewStateService.curState === this.ViewStateService.states.noDBorFilesloaded) return;
                if (this.ViewStateService.hierarchyState.isShown()) {
                    this.ModalService.close();
                } else {
                    // Initialize path if empty
                    if (!this.ViewStateService.hierarchyState.path || this.ViewStateService.hierarchyState.path.length === 0) {
                        const pathInfo = this.HierarchyLayoutService.findAllNonPartialPaths();
                        if (pathInfo?.possible?.[0]) {
                            this.ViewStateService.hierarchyState.path = pathInfo.possible[0];
                            this.ViewStateService.hierarchyState.curPathIdx = 0;
                        }
                    }
                    this.ViewStateService.hierarchyState.toggleHierarchy();
                    this.ModalService.open('views/showHierarchyModal.html');
                }
            },
            [km.saveBndl]: () => {
                // D4: save only where the data source can actually store it
                if (this.DataSourceService?.capabilities.canSave && this.ViewStateService.getPermission('saveBndlBtnClick')) {
                    this.DbObjLoadSaveService.saveBundle();
                }
            },
            [km.levelUp]: () => {
                if (this.ViewStateService.getPermission('labelAction')) {
                    this.ViewStateService.selectLevel(false, perspectiveOrder, this.LevelService);
                }
            },
            [km.levelDown]: () => {
                if (this.ViewStateService.getPermission('labelAction')) {
                    this.ViewStateService.selectLevel(true, perspectiveOrder, this.LevelService);
                }
            },
            [km.snapBoundaryToNearestTopBoundary]: () => this.handleSnapBoundary(true),
            [km.snapBoundaryToNearestBottomBoundary]: () => this.handleSnapBoundary(false),
            [km.snapBoundaryToNearestZeroCrossing]: () => this.handleSnapToZeroCrossing(),
            [km.toggleSideBarLeft]: () => {
                if (this.ViewStateService.getPermission('toggleSideBars') && this.ConfigProviderService.vals.activeButtons.openMenu) {
                    this.ViewStateService.toggleBundleListSideBar(motion.period);
                }
            },
            [km.toggleSideBarRight]: () => {
                if (this.ViewStateService.getPermission('toggleSideBars') && this.ConfigProviderService.vals.activeButtons.openMenu) {
                    this.ViewStateService.setPerspectivesSideBarOpen(!this.ViewStateService.getPerspectivesSideBarOpen());
                }
            },
            [km.selectItemsInSelection]: () => this.handleSelectItemsInSelection(),
            [km.selPrevItem]: () => this.handleSelPrevItem(e),
            [km.selNextItem]: () => this.handleSelNextItem(e),
            [km.selNextPrevItem]: () => this.handleSelNextPrevItem(e),
            [km.createNewItemAtSelection]: () => this.handleCreateNewItem(code, e),
            [km.undo]: () => {
                if (this.ViewStateService.getPermission('labelAction')) this.HistoryService.undo();
            },
            [km.redo]: () => {
                if (this.ViewStateService.getPermission('labelAction')) this.HistoryService.redo();
            },
            [km.deletePreselBoundary]: () => this.handleDeletePreselBoundary(e),
        };
    }

    // =============================================
    // Dispatch helpers — group repetitive patterns
    // =============================================

    private dispatchZoomAction(code, km) {
        if (!this.ViewStateService.getPermission('zoom')) return;

        var actions = {
            [km.zoomAll]: () => this.ViewStateService.setViewPort(0, this.SoundHandlerService.audioBuffer.length),
            [km.zoomIn]: () => this.ViewStateService.zoomViewPort(true, this.LevelService),
            [km.zoomOut]: () => this.ViewStateService.zoomViewPort(false, this.LevelService),
            [km.zoomSel]: () => this.ViewStateService.setViewPort(this.ViewStateService.curViewPort.selectS, this.ViewStateService.curViewPort.selectE),
            [km.shiftViewPortLeft]: () => this.ViewStateService.shiftViewPort(false),
            [km.shiftViewPortRight]: () => this.ViewStateService.shiftViewPort(true),
        };
        if (actions[code]) {
            actions[code]();
        }
    }

    private dispatchPlaybackAction(code, km, e) {
        if (!this.ViewStateService.getPermission('playaudio')) return;
        if (!this.ConfigProviderService.vals.restrictions.playback) return;

        if (code === km.playEntireFile) {
            this.SoundHandlerService.playFromTo(0, this.SoundHandlerService.audioBuffer.length);
            this.ViewStateService.animatePlayHead(0, this.SoundHandlerService.audioBuffer.length);
        }
        if (code === km.playAllInView) {
            if (!e.shiftKey) {
                this.SoundHandlerService.playFromTo(this.ViewStateService.curViewPort.sS, this.ViewStateService.curViewPort.eS);
                this.ViewStateService.animatePlayHead(this.ViewStateService.curViewPort.sS, this.ViewStateService.curViewPort.eS);
            } else {
                this.SoundHandlerService.playFromTo(this.ViewStateService.curViewPort.sS, this.SoundHandlerService.audioBuffer.length);
                this.ViewStateService.animatePlayHead(this.ViewStateService.curViewPort.sS, this.SoundHandlerService.audioBuffer.length, true);
            }
        }
        if (code === km.playSelected) {
            this.SoundHandlerService.playFromTo(this.ViewStateService.curViewPort.selectS, this.ViewStateService.curViewPort.selectE);
            this.ViewStateService.animatePlayHead(this.ViewStateService.curViewPort.selectS, this.ViewStateService.curViewPort.selectE);
        }
    }

    private dispatchCorrectionToolAction(code, km) {
        if (!this.ViewStateService.getPermission('labelAction')) return;
        if (!this.ConfigProviderService.vals.restrictions.correctionTool) return;

        var toolMap = {
            [km.selectFirstContourCorrectionTool]: 1,
            [km.selectSecondContourCorrectionTool]: 2,
            [km.selectThirdContourCorrectionTool]: 3,
            [km.selectFourthContourCorrectionTool]: 4,
            [km.selectFifthContourCorrectionTool]: 5,
            [km.selectNoContourCorrectionTool]: undefined,
        };
        if (code in toolMap) {
            this.ViewStateService.curCorrectionToolNr = toolMap[code];
        }
    }

    private dispatchExpandShrinkAction(code, km) {
        if (!this.ViewStateService.getPermission('labelAction')) return;
        if (!this.ConfigProviderService.vals.restrictions.editItemSize) return;

        // Map: keyMapping → [rightSide, negateTime]
        var expandMap = {
            [km.expandSelSegmentsRight]: [true, false],
            [km.expandSelSegmentsLeft]: [false, false],
            [km.shrinkSelSegmentsLeft]: [true, true],
            [km.shrinkSelSegmentsRight]: [false, true],
        };

        if (expandMap[code]) {
            this.handleExpandShrinkSegment(expandMap[code][0], expandMap[code][1]);
        }
    }

    // =============================================
    // Action handlers — complex individual actions
    // =============================================

    private handleSnapBoundary(isTop) {
        if (!this.ViewStateService.getPermission('labelAction')) return;
        if (!this.ConfigProviderService.vals.restrictions.editItemSize) return;

        var mouseSeg = this.ViewStateService.getcurMouseItem();
        var levelName = this.ViewStateService.getcurMouseLevelName();
        var levelType = this.ViewStateService.getcurMouseLevelType();
        var neighbor = this.ViewStateService.getcurMouseNeighbours();
        var minDist = this.LevelService.snapBoundary(isTop, levelName, mouseSeg, neighbor, levelType);
        if (minDist === false) {
            return;
        }
        if (levelType === 'EVENT') {
            this.HistoryService.updateCurChangeObj({
                'type': 'ANNOT',
                'action': 'MOVEEVENT',
                'name': levelName,
                'id': mouseSeg.id,
                'movedBy': minDist
            });
        } else if (levelType === 'SEGMENT') {
            this.HistoryService.updateCurChangeObj({
                'type': 'ANNOT',
                'action': 'MOVEBOUNDARY',
                'name': levelName,
                'id': mouseSeg.id,
                'movedBy': minDist,
                'position': 0
            });
        }
        this.HistoryService.addCurChangeObjToUndoStack();
    }

    private handleSnapToZeroCrossing() {
        if (!this.ViewStateService.getPermission('labelAction')) return;
        if (!this.ConfigProviderService.vals.restrictions.editItemSize) return;

        var dist;
        if (this.ViewStateService.getcurMouseLevelType() === 'SEGMENT') {
            if (!this.ViewStateService.getcurMouseisLast()) {
                dist = this.LevelService.calcDistanceToNearestZeroCrossing(this.ViewStateService.getcurMouseItem().sampleStart);
            } else {
                dist = this.LevelService.calcDistanceToNearestZeroCrossing(this.ViewStateService.getcurMouseItem().sampleStart + this.ViewStateService.getcurMouseItem().sampleDur + 1);
            }
        } else {
            dist = this.LevelService.calcDistanceToNearestZeroCrossing(this.ViewStateService.getcurMouseItem().samplePoint);
        }
        if (dist !== 0) {
            var seg = this.ViewStateService.getcurMouseItem();
            var levelName = this.ViewStateService.getcurMouseLevelName();
            var levelType = this.ViewStateService.getcurMouseLevelType();
            var action;
            if (levelType == 'SEGMENT') {
                this.LevelService.moveBoundary(levelName, seg.id, dist, this.ViewStateService.getcurMouseisFirst(), this.ViewStateService.getcurMouseisLast());
                action = 'MOVEBOUNDARY';
            } else {
                this.LevelService.moveEvent(levelName, seg.id, dist);
                action = 'MOVEEVENT';
            }
            this.HistoryService.updateCurChangeObj({
                'type': 'ANNOT',
                'action': action,
                'name': levelName,
                'id': seg.id,
                'movedBy': dist,
                'isFirst': this.ViewStateService.getcurMouseisFirst(),
                'isLast': this.ViewStateService.getcurMouseisLast()
            });
            this.HistoryService.addCurChangeObjToUndoStack();
        }
    }

    private getChangeTime() {
        if (this.ConfigProviderService.vals.labelCanvasConfig.addTimeMode === 'relative') {
            return this.ConfigProviderService.vals.labelCanvasConfig.addTimeValue * (this.SoundHandlerService.audioBuffer.length / 100);
        } else if (this.ConfigProviderService.vals.labelCanvasConfig.addTimeMode === 'absolute') {
            return parseInt(this.ConfigProviderService.vals.labelCanvasConfig.addTimeValue, 10);
        } else {
            this.ModalService.open('views/error.html', t('msg.expandConfig'));
            return 0;
        }
    }

    private handleExpandShrinkSegment(rightSide, negate) {
        if (this.ViewStateService.getcurClickLevelName() === undefined) {
            this.ModalService.open('views/error.html', t('msg.expandNoLevel'));
            return;
        }
        if (this.ViewStateService.getselected().length === 0) {
            this.ModalService.open('views/error.html', t('msg.expandNoSegments'));
            return;
        }
        var changeTime = this.getChangeTime();
        if (negate) changeTime = -changeTime;

        this.LevelService.expandSegment(rightSide, this.ViewStateService.getcurClickItems(), this.ViewStateService.getcurClickLevelName(), changeTime);
        this.HistoryService.addObjToUndoStack({
            'type': 'ANNOT',
            'action': 'EXPANDSEGMENTS',
            'name': this.ViewStateService.getcurClickLevelName(),
            'item': this.ViewStateService.getcurClickItems(),
            'rightSide': rightSide,
            'changeTime': changeTime
        });
        this.ViewStateService.selectBoundary();
    }

    private handleSelectItemsInSelection() {
        if (!this.ViewStateService.getPermission('labelAction')) return;
        if (this.ViewStateService.getcurClickLevelName() === undefined) {
            this.ModalService.open('views/error.html', t('msg.selectionNoLevel'));
            return;
        }
        this.ViewStateService.curClickItems = [];
        var prev = null;
        this.ViewStateService.getItemsInSelection(this.DataService.data.levels).forEach((item) => {
            if (prev === null) {
                this.ViewStateService.setcurClickItem(item);
            } else {
                this.ViewStateService.setcurClickItemMultiple(item, prev);
            }
            prev = item;
        });
        this.ViewStateService.selectBoundary();
    }

    private handleSelPrevItem(e) {
        if (!this.ViewStateService.getPermission('labelAction')) return;
        if (this.ViewStateService.getcurClickItems().length === 0) return;

        var lastNeighboursMove = this.LevelService.getItemNeighboursFromLevel(this.ViewStateService.getcurClickLevelName(), this.ViewStateService.getcurClickItems()[0].id, this.ViewStateService.getcurClickItems()[this.ViewStateService.getcurClickItems().length - 1].id);
        var neighbours = this.LevelService.getItemNeighboursFromLevel(this.ViewStateService.getcurClickLevelName(), lastNeighboursMove.left.id, lastNeighboursMove.left.id);
        if (lastNeighboursMove.left !== undefined) {
            var samplePos = lastNeighboursMove.left.sampleStart !== undefined ? lastNeighboursMove.left.sampleStart : lastNeighboursMove.left.samplePoint;
            if (samplePos > this.ViewStateService.curViewPort.sS) {
                if (e.shiftKey) {
                    this.ViewStateService.setcurClickItemMultiple(lastNeighboursMove.left, neighbours.right);
                } else {
                    this.ViewStateService.setcurClickItem(lastNeighboursMove.left);
                }
                this.LevelService.setlasteditArea('_' + lastNeighboursMove.left.id);
                this.ViewStateService.selectBoundary();
            }
        }
    }

    private handleSelNextItem(e) {
        if (!this.ViewStateService.getPermission('labelAction')) return;
        if (this.ViewStateService.getcurClickItems().length === 0) return;

        var lastNeighboursMove = this.LevelService.getItemNeighboursFromLevel(this.ViewStateService.getcurClickLevelName(), this.ViewStateService.getcurClickItems()[0].id, this.ViewStateService.getcurClickItems()[this.ViewStateService.getcurClickItems().length - 1].id);
        var neighbours = this.LevelService.getItemNeighboursFromLevel(this.ViewStateService.getcurClickLevelName(), lastNeighboursMove.right.id, lastNeighboursMove.right.id);
        if (lastNeighboursMove.right !== undefined) {
            var endPos = lastNeighboursMove.right.sampleStart !== undefined
                ? lastNeighboursMove.right.sampleStart + lastNeighboursMove.right.sampleDur
                : lastNeighboursMove.right.samplePoint;
            if (endPos < this.ViewStateService.curViewPort.eS) {
                if (e.shiftKey) {
                    this.ViewStateService.setcurClickItemMultiple(lastNeighboursMove.right, neighbours.left);
                } else {
                    this.ViewStateService.setcurClickItem(lastNeighboursMove.right);
                }
                this.LevelService.setlasteditArea('_' + lastNeighboursMove.right.id);
                this.ViewStateService.selectBoundary();
            }
        }
    }

    private handleSelNextPrevItem(e) {
        if (!this.ViewStateService.getPermission('labelAction')) return;
        if (this.ViewStateService.getcurClickItems().length === 0) return;

        var idLeft = this.ViewStateService.getcurClickItems()[0].id;
        var idRight = this.ViewStateService.getcurClickItems()[this.ViewStateService.getcurClickItems().length - 1].id;
        var lastNeighboursMove = this.LevelService.getItemNeighboursFromLevel(this.ViewStateService.getcurClickLevelName(), idLeft, idRight);

        if (e.shiftKey) {
            if (lastNeighboursMove.left !== undefined) {
                var leftPos = lastNeighboursMove.left.sampleStart !== undefined ? lastNeighboursMove.left.sampleStart : lastNeighboursMove.left.samplePoint;
                if (leftPos >= this.ViewStateService.curViewPort.sS) {
                    this.ViewStateService.setcurClickItem(lastNeighboursMove.left, lastNeighboursMove.left.sampleStart === undefined ? lastNeighboursMove.left.id : undefined);
                    this.LevelService.setlasteditArea('_' + lastNeighboursMove.left.id);
                }
            }
        } else {
            if (lastNeighboursMove.right !== undefined) {
                var rightEnd = lastNeighboursMove.right.sampleStart !== undefined
                    ? lastNeighboursMove.right.sampleStart + lastNeighboursMove.right.sampleDur
                    : lastNeighboursMove.right.samplePoint;
                if (rightEnd <= this.ViewStateService.curViewPort.eS) {
                    this.ViewStateService.setcurClickItem(lastNeighboursMove.right);
                    this.LevelService.setlasteditArea('_' + lastNeighboursMove.right.id);
                }
            }
        }
    }

    private handleCreateNewItem(code, e) {
        // auto action in modal when open
        if (this.ModalService.isOpen) {
            if (this.ModalService.force === false) {
                this.ModalService.confirmContent();
            }
            return;
        }

        if (this.ViewStateService.curClickLevelIndex === undefined) {
            this.ModalService.open('views/error.html', t('msg.modifyNoLevel'));
            return;
        }
        if (!this.ViewStateService.getPermission('labelAction')) return;
        if (!this.ConfigProviderService.vals.restrictions.addItem) return;

        if (this.ViewStateService.getselectedRange().start === this.ViewStateService.curViewPort.selectS && this.ViewStateService.getselectedRange().end === this.ViewStateService.curViewPort.selectE) {
            if (this.ViewStateService.getcurClickItems().length === 1) {
                if (this.ViewStateService.getselectedRange().start >= this.ViewStateService.curViewPort.sS && this.ViewStateService.getselectedRange().end <= this.ViewStateService.curViewPort.eS) {
                    this.ViewStateService.setEditing(true);
                    this.LevelService.openEditArea(this.ViewStateService.getcurClickItems()[0], this.LevelService.getlasteditAreaElem(), this.ViewStateService.getcurClickLevelType());
                    this.ViewStateService.setcursorInTextField(true);
                }
            } else {
                this.ModalService.open('views/error.html', t('msg.modifySingle'));
            }
        } else {
            if (this.ViewStateService.curViewPort.selectE === -1 && this.ViewStateService.curViewPort.selectS === -1) {
                this.ModalService.open('views/error.html', t('msg.modifyOrInsert'));
            } else {
                var seg = this.LevelService.getClosestItem(this.ViewStateService.curViewPort.selectS, this.ViewStateService.getcurClickLevelName(), this.SoundHandlerService.audioBuffer.length).current;
                if (this.ViewStateService.getcurClickLevelType() === 'SEGMENT') {
                    this.handleInsertSegment(seg);
                } else {
                    this.handleInsertEvent(seg);
                }
            }
        }
    }

    private handleInsertSegment(seg) {
        if (seg === undefined) {
            var insSeg = this.LevelService.insertSegment(this.ViewStateService.getcurClickLevelName(), this.ViewStateService.curViewPort.selectS, this.ViewStateService.curViewPort.selectE, this.ConfigProviderService.vals.labelCanvasConfig.newSegmentName);
            if (!insSeg.ret) {
                this.ModalService.open('views/error.html', t('msg.noInsert'));
            } else {
                this.HistoryService.addObjToUndoStack({
                    'type': 'ANNOT',
                    'action': 'INSERTSEGMENTS',
                    'name': this.ViewStateService.getcurClickLevelName(),
                    'start': this.ViewStateService.curViewPort.selectS,
                    'end': this.ViewStateService.curViewPort.selectE,
                    'ids': insSeg.ids,
                    'segName': this.ConfigProviderService.vals.labelCanvasConfig.newSegmentName
                });
            }
        } else {
            if (seg.sampleStart === this.ViewStateService.curViewPort.selectS && (seg.sampleStart + seg.sampleDur + 1) === this.ViewStateService.curViewPort.selectE) {
                this.LevelService.setlasteditArea('_' + seg.id);
                this.LevelService.openEditArea(seg, this.LevelService.getlasteditAreaElem(), this.ViewStateService.getcurClickLevelType());
                this.ViewStateService.setEditing(true);
            } else {
                var insSeg = this.LevelService.insertSegment(this.ViewStateService.getcurClickLevelName(), this.ViewStateService.curViewPort.selectS, this.ViewStateService.curViewPort.selectE, this.ConfigProviderService.vals.labelCanvasConfig.newSegmentName);
                if (!insSeg.ret) {
                    this.ModalService.open('views/error.html', t('msg.noInsert'));
                } else {
                    this.HistoryService.addObjToUndoStack({
                        'type': 'ANNOT',
                        'action': 'INSERTSEGMENTS',
                        'name': this.ViewStateService.getcurClickLevelName(),
                        'start': this.ViewStateService.curViewPort.selectS,
                        'end': this.ViewStateService.curViewPort.selectE,
                        'ids': insSeg.ids,
                        'segName': this.ConfigProviderService.vals.labelCanvasConfig.newSegmentName
                    });
                }
            }
        }
    }

    private handleInsertEvent(seg) {
        var levelDef = this.ConfigProviderService.getLevelDefinition(this.ViewStateService.getcurClickLevelName());
        if (typeof levelDef.anagestConfig === 'undefined') {
            var insPoint = this.LevelService.insertEvent(this.ViewStateService.getcurClickLevelName(), this.ViewStateService.curViewPort.selectS, this.ConfigProviderService.vals.labelCanvasConfig.newEventName);
            if (insPoint.alreadyExists) {
                this.LevelService.setlasteditArea('_' + seg.id);
                this.LevelService.openEditArea(seg, this.LevelService.getlasteditAreaElem(), this.ViewStateService.getcurClickLevelType());
                this.ViewStateService.setEditing(true);
            } else {
                this.HistoryService.addObjToUndoStack({
                    'type': 'ANNOT',
                    'action': 'INSERTEVENT',
                    'name': this.ViewStateService.getcurClickLevelName(),
                    'start': this.ViewStateService.curViewPort.selectS,
                    'id': insPoint.id,
                    'pointName': this.ConfigProviderService.vals.labelCanvasConfig.newEventName
                });
            }
        } else {
            this.AnagestService.insertAnagestEvents();
        }
    }

    private handleDeletePreselBoundary(e) {
        if (!this.ViewStateService.getPermission('labelAction')) return;
        e.preventDefault();

        var seg = this.ViewStateService.getcurMouseItem();
        var cseg = this.ViewStateService.getcurClickItems();
        var isFirst = this.ViewStateService.getcurMouseisFirst();
        var isLast = this.ViewStateService.getcurMouseisLast();
        var levelName = this.ViewStateService.getcurMouseLevelName();
        var type = this.ViewStateService.getcurMouseLevelType();

        if (!e.shiftKey) {
            this.handleDeleteBoundary(seg, levelName, type, isFirst, isLast);
        } else {
            this.handleDeleteSegments(cseg, levelName);
        }
    }

    private handleDeleteBoundary(seg, levelName, type, isFirst, isLast) {
        if (!this.ConfigProviderService.vals.restrictions.deleteItemBoundary) return;
        if (seg === undefined) return;

        var neighbour = this.LevelService.getItemNeighboursFromLevel(levelName, seg.id, seg.id);
        if (type === 'SEGMENT') {
            var deletedSegment = this.LevelService.deleteBoundary(levelName, seg.id, isFirst, isLast);
            this.HistoryService.updateCurChangeObj({
                'type': 'ANNOT',
                'action': 'DELETEBOUNDARY',
                'name': levelName,
                'id': seg.id,
                'isFirst': isFirst,
                'isLast': isLast,
                'deletedSegment': deletedSegment
            });
            var neighbourId = neighbour.left !== undefined ? neighbour.left.id : -1;
            var deletedLinks = this.LinkService.deleteLinkBoundary(seg.id, neighbourId, this.LevelService);
            this.HistoryService.updateCurChangeObj({
                'type': 'ANNOT',
                'action': 'DELETELINKBOUNDARY',
                'name': levelName,
                'id': seg.id,
                'neighbourId': neighbourId,
                'deletedLinks': deletedLinks
            });
            this.HistoryService.addCurChangeObjToUndoStack();
            var lastEventMove = this.LevelService.getClosestItem(this.ViewStateService.getLasPcm() + this.ViewStateService.curViewPort.sS, levelName, this.SoundHandlerService.audioBuffer.length);
            if (lastEventMove.current !== undefined && lastEventMove.nearest !== undefined) {
                var lastNeighboursMove = this.LevelService.getItemNeighboursFromLevel(levelName, lastEventMove.nearest.id, lastEventMove.nearest.id);
                this.ViewStateService.setcurMouseItem(lastEventMove.nearest, lastNeighboursMove, this.ViewStateService.getLasPcm(), lastEventMove.isFirst, lastEventMove.isLast);
            }
            this.ViewStateService.setcurClickItem(deletedSegment.clickSeg);
        } else {
            var deletedPoint = this.LevelService.deleteEvent(levelName, seg.id);
            if (deletedPoint !== false) {
                this.HistoryService.updateCurChangeObj({
                    'type': 'ANNOT',
                    'action': 'DELETEEVENT',
                    'name': levelName,
                    'start': deletedPoint.samplePoint,
                    'id': deletedPoint.id,
                    'pointName': deletedPoint.labels[0].value
                });
                this.HistoryService.addCurChangeObjToUndoStack();
                var lastEventMove = this.LevelService.getClosestItem(this.ViewStateService.getLasPcm() + this.ViewStateService.curViewPort.sS, levelName, this.SoundHandlerService.audioBuffer.length);
                if (lastEventMove.current !== undefined && lastEventMove.nearest !== undefined) {
                    var lastNeighboursMove = this.LevelService.getItemNeighboursFromLevel(levelName, lastEventMove.nearest.id, lastEventMove.nearest.id);
                    this.ViewStateService.setcurMouseItem(lastEventMove.nearest, lastNeighboursMove, this.ViewStateService.getLasPcm(), lastEventMove.isFirst, lastEventMove.isLast);
                }
            } else {
                this.ViewStateService.setcurMouseItem(undefined, undefined, undefined, undefined, undefined);
            }
        }
    }

    private handleDeleteSegments(cseg, levelName) {
        if (!this.ConfigProviderService.vals.restrictions.deleteItem) return;
        if (cseg === undefined || cseg.length === 0) return;

        if (this.ViewStateService.getcurClickLevelType() === 'SEGMENT') {
            var deletedSegment = this.LevelService.deleteSegments(levelName, cseg[0].id, cseg.length);
            this.HistoryService.updateCurChangeObj({
                'type': 'ANNOT',
                'action': 'DELETESEGMENTS',
                'name': levelName,
                'id': cseg[0].id,
                'length': cseg.length,
                'deletedSegment': deletedSegment
            });
            var deletedLinks = this.LinkService.deleteLinkSegment(cseg);
            this.HistoryService.updateCurChangeObj({
                'type': 'ANNOT',
                'action': 'DELETELINKSEGMENT',
                'name': levelName,
                'segments': cseg,
                'deletedLinks': deletedLinks
            });
            this.HistoryService.addCurChangeObjToUndoStack();
            var lastEventMove = this.LevelService.getClosestItem(this.ViewStateService.getLasPcm() + this.ViewStateService.curViewPort.sS, levelName, this.SoundHandlerService.audioBuffer.length);
            if (lastEventMove.current !== undefined && lastEventMove.nearest !== undefined) {
                var lastNeighboursMove = this.LevelService.getItemNeighboursFromLevel(levelName, lastEventMove.nearest.id, lastEventMove.nearest.id);
                this.ViewStateService.setcurMouseItem(lastEventMove.nearest, lastNeighboursMove, this.ViewStateService.getLasPcm(), lastEventMove.isFirst, lastEventMove.isLast);
            }
            this.ViewStateService.setcurClickItem(deletedSegment.clickSeg);
        } else {
            this.ModalService.open('views/error.html', t('msg.noDeleteOnPoint'));
        }
    }

}

export const handleGlobalKeystrokesService = new HandleGlobalKeyStrokes();

