import {HttpErrorResponse} from '@angular/common/http';
import {forkJoin, Subscription} from 'rxjs';
import {Component, OnDestroy, OnInit, ViewChild, ChangeDetectionStrategy} from '@angular/core';
import {ActivatedRoute, Router} from '@angular/router';
import { MatTabChangeEvent, MatTabGroup, MatTab } from '@angular/material/tabs';
import {Overlay, OverlayRef} from '@angular/cdk/overlay';
import { Portal, CdkPortal } from '@angular/cdk/portal';

import {LapCountDecrement, NhbkDialogService, PromptDialogComponent} from '../shared';
import {NotificationsService} from '../notifications';
import {dateOffset2TimeDuration} from '../date/util';
import {DurationSelectorDialogComponent, DurationSelectorDialogData, DurationSelectorDialogResult, NhbkDateOffset} from '../date';

import {GroupService} from './group.service';
import {WebSocketService} from '../websocket';
import {GroupActionService} from './group-action.service';
import {NhbkMatDialog} from '../material-workaround';

import {Character, CharacterService} from '../character';
import {Effect} from '../effect';

import {LoginService} from '../user';
import {MonsterService} from '../monster';
import {Item, ItemService} from '../item';
import {ItemTemplate} from '../item-template';

import {FighterSelectorComponent, FighterSelectorDialogData} from './fighter-selector.component';
import {Fighter, Group, GroupConfig, GroupInvite, Npc} from './group.model';
import {CharacterSheetDialogComponent} from './character-sheet-dialog.component';
import {openCreateItemDialog} from './create-item-dialog.component';
import {GroupAddEffectDialogComponent, GroupAddEffectDialogData, GroupAddEffectDialogResult} from './group-add-effect-dialog.component';
import {CharacterSearchResponse, UserSearchResponse} from '../api/responses';
import {DateSelectorDialogComponent, DateSelectorDialogData, DateSelectorDialogResult} from '../date/date-selector-dialog.component';
import {EditNpcDialogComponent, EditNpcDialogData, EditNpcDialogResult} from './edit-npc-dialog.component';
import {filter, map} from 'rxjs/operators';
import {CommandSuggestionType, QuickAction, QuickCommandService} from '../quick-command';
import {ItemDialogComponent} from '../item/item-dialog.component';
import {GroupConfigDialogComponent, GroupConfigDialogData, GroupConfigDialogResult} from './group-config-dialog.component';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatCard, MatCardTitle, MatCardContent, MatCardActions, MatCardHeader, MatCardSubtitle } from '@angular/material/card';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatIcon } from '@angular/material/icon';
import { ValueEditorComponent } from '../shared/value-editor.component';
import { DateComponent } from '../date/date.component';
import { TimeSliderComponent } from '../date/time-slider.component';
import { EventsComponent } from '../event/events.component';
import { ItemListComponent } from '../item/item-list.component';
import {MatDivider, MatList, MatListItem, MatListItemIcon, MatListItemLine, MatListItemMeta, MatListItemTitle} from '@angular/material/list';
import { MatChipSet, MatChip } from '@angular/material/chips';
import { MatRipple } from '@angular/material/core';
import { FighterPanelComponent } from './fighter-panel.component';
import { GroupLootPanelComponent } from './group-loot-panel.component';
import { GroupHistoryComponent } from './group-history.component';
import {MatFormField, MatLabel} from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { FormsModule } from '@angular/forms';
import { MatRadioGroup, MatRadioButton } from '@angular/material/radio';
import { UsefulDataComponent } from '../useful-data/useful-data.component';
import { MarkdownPipe } from '../markdown/markdown.pipe';
import {EntropyKind, entropyPointsNeeded, EntropyRollDialogComponent, EntropyRollDialogData, EntropyRollDialogResult} from '../entropy';

@Component({
    templateUrl: './group.component.html',
    styleUrls: ['./group.component.scss'],
    providers: [GroupActionService],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatLabel, MatProgressSpinner, MatTabGroup, MatTab, MatCard, MatToolbar, MatCardTitle, MatIconButton, MatMenuTrigger, MatIcon, MatMenu, MatMenuItem, MatCardContent, ValueEditorComponent, DateComponent, TimeSliderComponent, EventsComponent, MatCardActions, MatButton, MatCardHeader, ItemListComponent, MatListItemIcon, MatChipSet, MatChip, MatList, MatListItem, MatListItemTitle, MatListItemLine, MatListItemMeta, MatRipple, MatDivider, FighterPanelComponent, GroupLootPanelComponent, GroupHistoryComponent, CdkPortal, MatCardSubtitle, MatFormField, MatInput, FormsModule, MatRadioGroup, MatRadioButton, UsefulDataComponent, MarkdownPipe]
})
export class GroupComponent implements OnInit, OnDestroy {
    public group: Group;

    public currentTabIndex = 0;
    public currentTab = 'infos';
    public tabs: Array<{ hash: string }> = [
        {hash: 'infos'},
        {hash: 'characters'},
        {hash: 'combat'},
        {hash: 'loot'},
        {hash: 'history'},
    ];

    public loadingGroup = false;

    @ViewChild('groupHistory')
    public groupHistory?: GroupHistoryComponent;

    @ViewChild('changeOwnershipDialog', {static: true})
    public changeOwnershipDialog: Portal<any>;
    public changeOwnershipOverlayRef: OverlayRef;
    public selectedCharacter: Character;
    public changeOwnershipNewOwner: UserSearchResponse;
    public filterSearchUser: string | null = null;
    public filteredUsers: UserSearchResponse[] = [];

    @ViewChild('inviteCharacterModal', {static: true})
    public inviteCharacterModal: Portal<any>;
    public inviteCharacterOverlayRef: OverlayRef;
    public searchNameInvite: string;
    public filteredInvitePlayers: CharacterSearchResponse[] = [];
    public selectedInviteCharacter?: Character;

    private charactersSubscriptions: { [characterId: number]: { notification: Subscription } } = {};
    private addedCharacterSub: Subscription;
    private removedCharacterSub: Subscription;
    private routeSub: Subscription;
    private routeFragmentSub: Subscription;
    private groupNotificationSub: Subscription;

    public npcs: Npc[] = [];
    public readonly entropyPointsNeeded = entropyPointsNeeded;

    constructor(
        private readonly route: ActivatedRoute,
        private readonly router: Router,
        private readonly dialog: NhbkMatDialog,
        public readonly loginService: LoginService,
        private readonly groupService: GroupService,
        private readonly monsterService: MonsterService,
        private readonly notification: NotificationsService,
        private readonly actionService: GroupActionService,
        private readonly websocketService: WebSocketService,
        private readonly overlay: Overlay,
        private readonly nhbkDialogService: NhbkDialogService,
        private readonly itemService: ItemService,
        private readonly characterService: CharacterService,
        private readonly quickCommandService: QuickCommandService,
    ) {
    }


    /* Tabs */

    getTabIndexFromHash(hash: string): number {
        return this.tabs.findIndex(t => t.hash === hash);
    }

    selectTab(tabChangeEvent: MatTabChangeEvent): boolean {
        if (tabChangeEvent.index < this.tabs.length) {
            this.currentTab = this.tabs[tabChangeEvent.index].hash;
            window.location.hash = this.currentTab;
        }
        return false;
    }

    /* Infos tab */

    changeGroupValue(key: string, value: any) {
        this.groupService.editGroupValue(this.group.id, key, value).subscribe(
            () => {
                this.group.data.changeValue(key, value);
            }
        );
    }

    addTime(dateOffset: NhbkDateOffset) {
        let time = dateOffset2TimeDuration(dateOffset);
        let changes = this.group.updateTime('time', time);
        forkJoin([
            this.groupService.addTime(this.group.id, dateOffset),
            this.groupService.saveChangedTime(this.group.id, changes)
        ]).subscribe(([newDate]) => {
            this.group.data.changeValue('date', newDate);
        });
    }

    /* Characters tab */

    displayCharacterSheet(character: Character) {
        this.dialog.openFullScreen(CharacterSheetDialogComponent, {
            data: {character},
        });
    }

    createNpc() {
        this.router.navigate(['/gm/character/create'], {
            queryParams: {
                isNpc: true,
                groupId: this.group.id
            }
        });
        return false;
    }

    activeAllCharacter(active: boolean) {
        for (let i = 0; i < this.group.characters.length; i++) {
            let character = this.group.characters[i];
            this.characterService.changeGmData(character.id, 'active', active).subscribe(
                change => {
                    character.changeActive(change.value);
                }
            );
        }
    }

    toggleActiveCharacter(character) {
        this.characterService.changeGmData(character.id, 'active', !character.active).subscribe(
            change => {
                character.changeActive(change.value);
                if (!change.value) {
                    if (this.group.pendingModifierChanges) {
                        this.groupService.saveChangedTime(this.group.id, this.group.pendingModifierChanges).subscribe();
                        this.group.pendingModifierChanges = undefined;
                    }
                }
            }
        );
    }

    takeOwnership(character) {
        this.characterService.changeGmData(character.id, 'ownerId', 0).subscribe(
            change => {
                character.user = change.value;
                this.notification.success('Modification personnage', 'Ce personnage vous appartient a présent');
            }
        );
    }

    setOwnership(user: UserSearchResponse) {
        let character = this.selectedCharacter;
        this.characterService.changeGmData(character.id, 'ownerId', user.id).subscribe(
            change => {
                character.user = change.value;
                this.notification.success('Modification personnage', 'Ce personnage a changé de propriétaire');
            }
        );
    }

    openChangeOwnershipDialog(character: Character) {
        this.selectedCharacter = character;

        this.changeOwnershipOverlayRef = this.nhbkDialogService.openCenteredBackdropDialog(this.changeOwnershipDialog);
    }

    kickCharacter(character: Character) {
        this.characterService.quitGroup(character.id).subscribe(_ => {
            this.group.removeCharacter(character.id);
        });
    }

    closeChangeOwnershipDialog() {
        this.changeOwnershipOverlayRef.detach();
    }

    changeOwnershipConfirm() {
        this.setOwnership(this.changeOwnershipNewOwner);
        this.closeChangeOwnershipDialog();
    }

    openInviteCharacterModal() {
        this.inviteCharacterOverlayRef = this.nhbkDialogService.openCenteredBackdropDialog(this.inviteCharacterModal);
    }

    closeInviteCharacterModal() {
        this.inviteCharacterOverlayRef.detach();
    }

    updateFilteredPlayer() {
        if (!this.searchNameInvite) {
            this.filteredInvitePlayers = [];
            return;
        }
        this.groupService.searchPlayersForInvite(this.searchNameInvite).subscribe(
            res => {
                this.filteredInvitePlayers = res;
            }
        );
    }

    _removeFromInvited(characterId: number): void {
        let idx = this.group.invited.findIndex(char => char.id === characterId);
        if (idx !== -1) {
            this.group.invited.splice(idx, 1);
        }
    }

    _removeFromInvites(characterId: number): void {
        let idx = this.group.invites.findIndex(char => char.id === characterId);
        if (idx !== -1) {
            this.group.invites.splice(idx, 1);
        }
    }

    cancelInvite(character): boolean {
        this.characterService.cancelInvite(character.id, this.group.id).subscribe(
            res => {
                this._removeFromInvited(res.characterId);
                this._removeFromInvites(res.characterId);
            }
        );
        return false;
    }

    acceptInvite(invite: GroupInvite) {
        this.characterService.joinGroup(invite.id, this.group.id).subscribe(
            () => {
                this._removeFromInvited(invite.id);
                this._removeFromInvites(invite.id);
            }
        );
        return false;
    }

    inviteCharacter(character: { id: number }) {
        this.closeInviteCharacterModal();
        this.groupService.inviteCharacter(this.group.id, character.id).subscribe(
            res => {
                this.group.onAddInvite(res);
                for (let i = 0; i < this.filteredInvitePlayers.length; i++) {
                    let char = this.filteredInvitePlayers[i];
                    if (char.id === res.id) {
                        this.filteredInvitePlayers.splice(i, 1);
                        break;
                    }
                }
            }
        );
        return false;
    }

    updateSearchUser() {
        if (this.filterSearchUser) {
            this.loginService.searchUser(this.filterSearchUser).subscribe(
                res => {
                    this.filteredUsers = res;
                }
            );
        } else {
            this.filteredUsers = [];
        }
    }

    /* Misc */

    unregisterCharacterNotification(character: Character) {
        if (character.id in this.charactersSubscriptions) {
            this.charactersSubscriptions[character.id].notification.unsubscribe();
        }
    }

    registerCharacterNotification(character: Character) {
        let notifSub = character.onNotification.subscribe(notificationData => {
            this.notification.info('', character.name + ':' + notificationData.message);
        });

        this.charactersSubscriptions[character.id] = {notification: notifSub};
    }

    private clearGroupSub() {
        if (!this.group) {
            return;
        }

        for (let character of this.group.characters) {
            this.unregisterCharacterNotification(character);
        }

        this.websocketService.unregisterElement(this.group);
        this.groupNotificationSub.unsubscribe();
        this.group.dispose();
        this.addedCharacterSub.unsubscribe();
        this.removedCharacterSub.unsubscribe();
    }

    ngOnDestroy(): void {
        this.clearGroupSub();
        this.routeSub.unsubscribe();
        this.routeFragmentSub.unsubscribe();
        this.quickCommandService.unregisterActions('group');
    }

    ngOnInit() {
        this.actionService.registerAction('displayCharacterSheet').subscribe(
            data => {
                this.displayCharacterSheet(data.data);
            });

        this.routeSub = this.route.params.subscribe(
            params => {
                let id = +params['id'];
                this.loadingGroup = true;
                this.groupService.getGroup(id).subscribe(
                    group => {
                        this.clearGroupSub();
                        this.group = group;
                        this.groupNotificationSub = group.onNotification.subscribe(notificationData => {
                            this.notification.info('', notificationData.message);
                        });
                        for (let character of this.group.characters) {
                            this.registerCharacterNotification(character);
                        }
                        this.addedCharacterSub = this.group.characterAdded.subscribe(character => {
                            this.registerCharacterNotification(character);
                        });
                        this.removedCharacterSub = this.group.characterRemoved.subscribe(character => {
                            this.unregisterCharacterNotification(character);
                        });
                        this.websocketService.registerElement(this.group);
                        this.loadingGroup = false;
                        this.group.characterJoining.subscribe((characterId) => {
                            this.characterService.getCharacter(characterId).subscribe((character) => {
                                this.group.addCharacter(character);
                            });
                        });
                        this.groupService.getNpcs(id).subscribe((npcs) => {
                            this.npcs = npcs;
                        });
                        this.registerQuickActions();
                    },
                    (error) => {
                        this.loadingGroup = false;
                        if (error instanceof HttpErrorResponse && (error.status === 403 || error.status === 404)) {
                            this.notification.error('Groupe introuvable ou accès refusé');
                            this.router.navigate(['/gm', 'group', 'list']);
                            return;
                        }
                        throw error;
                    }
                );
            }
        );

        this.routeFragmentSub = this.route.fragment
            .pipe(
                filter(fragment => !!fragment),
                map(fragment => fragment!),
                map(fragment => fragment.indexOf('?') === -1 ? fragment : fragment.substring(0, fragment.indexOf('?')))
            ).subscribe(value => {
                this.currentTabIndex = this.getTabIndexFromHash(value);
                this.currentTab = value;
            });
    }

    openAddEffectDialog(effect?: Effect) {
        const dialogRef = this.dialog.openFullScreen<GroupAddEffectDialogComponent, GroupAddEffectDialogData, GroupAddEffectDialogResult>(
            GroupAddEffectDialogComponent, {
                data: {effect, fighters: this.group.fighters},
                closeOnNavigation: false
            });
        dialogRef.afterClosed().subscribe(result => {
            if (!result) {
                return;
            }

            const {modifier, fighters} = result;
            for (let fighter of fighters) {
                if (modifier.durationType === 'lap') {
                    modifier.lapCountDecrement = new LapCountDecrement();
                    let currentFighter = this.group.currentFighter;
                    if (!currentFighter) {
                        currentFighter = fighter;
                    }
                    modifier.lapCountDecrement.fighterId = currentFighter.id;
                    modifier.lapCountDecrement.fighterIsMonster = currentFighter.isMonster;
                    modifier.lapCountDecrement.when = 'BEFORE';
                }
                if (fighter.isMonster) {
                    this.monsterService.addModifier(fighter.id, modifier).subscribe(
                        fighter.monster.onAddModifier.bind(fighter.monster)
                    );
                } else {
                    this.characterService.addModifier(fighter.id, modifier).subscribe(
                        fighter.character.onAddModifier.bind(fighter.character)
                    );
                }
            }
        });
    }

    usefulDataAction(event: { action: string, data: any }) {
        switch (event.action) {
            case 'applyEffect': {
                let effect: Effect = event.data;
                this.openAddEffectDialog(effect);
                break;
            }
            case 'addItem': {
                let itemTemplate: ItemTemplate = event.data;
                openCreateItemDialog(this.dialog, (item) => {
                    const dialogRef = this.dialog.open<FighterSelectorComponent, FighterSelectorDialogData, Fighter[]>(
                        FighterSelectorComponent, {
                            data: {
                                group: this.group,
                                title: 'Ajout de l\'objet',
                                subtitle: item.data.name || itemTemplate.name
                            },
                            autoFocus: false
                        });

                    dialogRef.afterClosed().subscribe(fighters => {
                        if (!fighters) {
                            return;
                        }
                        for (let fighter of fighters) {
                            if (fighter.isMonster) {
                                this.itemService.addItemTo('monster', fighter.id, item.template.id, item.data).subscribe();
                            } else {
                                this.itemService.addItemTo('character', fighter.id, item.template.id, item.data).subscribe();
                            }
                        }
                    });
                }, false, itemTemplate, false);
            }
        }
    }

    openEditGroupNameDialog() {
        const dialogRef = this.dialog.open(PromptDialogComponent, {
            data: {
                confirmText: 'CHANGER',
                cancelText: 'ANNULER',
                placeholder: 'Nom',
                title: 'Renommer le groupe',
                initialValue: this.group.name
            }
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (!result) {
                return;
            }
            this.groupService.editGroupValue(this.group.id, 'name', result.text)
                .subscribe(() => {
                    this.group.name = result.text;
                });
        });
    }

    openDateSelectorDialog(): void {
        const dialogRef = this.dialog.open<DateSelectorDialogComponent, DateSelectorDialogData, DateSelectorDialogResult>(
            DateSelectorDialogComponent, {
                data: {
                    date: this.group.data.date,
                    title: 'Définir la date du groupe'
                }
            });

        dialogRef.afterClosed().subscribe((result) => {
            if (!result) {
                return;
            }
            this.changeGroupValue('date', result.date);
        });
    }

    openDurationSelector() {
        const dialogRef = this.dialog.open<DurationSelectorDialogComponent, DurationSelectorDialogData, DurationSelectorDialogResult>(
            DurationSelectorDialogComponent,
            {
                autoFocus: false,
                data: {
                    title: 'Modification de la date'
                }
            }
        );

        dialogRef.afterClosed().subscribe((result) => {
            if (!result) {
                return;
            }
            this.addTime(result.duration);
        });
    }

    openCreateNpcDialog() {
        const dialogRef = this.dialog.openFullScreen<EditNpcDialogComponent, EditNpcDialogData, EditNpcDialogResult>(
            EditNpcDialogComponent,
            {data: {}}
        );
        dialogRef.afterClosed().subscribe((result) => {
            if (!result) {
                return;
            }

            this.groupService.createNpc(this.group.id, {
                name: result.name,
                data: result.data
            }).subscribe((npc) => {
                this.npcs.push(npc);
            });
        })
    }

    openEditNpcDialog(npc: Npc) {
        const dialogRef = this.dialog.openFullScreen<EditNpcDialogComponent, EditNpcDialogData, EditNpcDialogResult>(
            EditNpcDialogComponent,
            {
                data: {npc}
            }
        );

        dialogRef.afterClosed().subscribe((result) => {
            if (!result) {
                return;
            }

            this.groupService.editNpc(npc.id, {
                name: result.name,
                data: result.data
            }).subscribe((editedNpc) => {
                let index = this.npcs.indexOf(npc);
                if (index !== -1) {
                    this.npcs[index] = editedNpc;
                }
            });
        })
    }

    private registerQuickActions() {
        let commands: QuickAction[] = [];

        commands.push(...this.group.characters.map(c => ({
            icon: 'ra-player',
            iconFontSet: 'ra',
            iconColor: '#' + c.color,
            displayText: c.name,
            canBeUsedInRecent: false,
            priority: 50,
            type: CommandSuggestionType.Personnage,
            action: () => this.displayCharacterSheet(c)
        } as QuickAction)));

        commands.push({
            type: CommandSuggestionType.Action,
            icon: 'update',
            priority: 40,
            displayText: 'Avancer le temps',
            canBeUsedInRecent: true,
            action: () => this.openDurationSelector(),
        })
        commands.push({
            type: CommandSuggestionType.Action,
            icon: 'add',
            priority: 40,
            displayText: 'Crée un PNJ',
            canBeUsedInRecent: true,
            action: () => this.openCreateNpcDialog(),
        })
        this.quickCommandService.registerActions('group', commands);
    }

    openItemDialog(item: Item) {
        this.dialog.open(ItemDialogComponent, {
            data: {item},
            autoFocus: false
        });
    }

    removeItemsFromShownList(items: Item[]) {
        for (let item of items) {
            this.itemService.updateItem(item.id, {...item.data, shownToGm: undefined}).subscribe((partialItem => {
                item.data.shownToGm = partialItem.data.shownToGm;
            }));
        }
    }

    openEntropyRollDialog(kind: EntropyKind): void {
        const dialogRef = this.dialog.open<EntropyRollDialogComponent, EntropyRollDialogData, EntropyRollDialogResult>(
            EntropyRollDialogComponent,
            {
                autoFocus: false,
                data: {
                    groupId: this.group.id,
                    kind,
                    points: (kind === 'mankdebol' ? this.group.data.mankdebol : this.group.data.debilibeuk) ?? 0,
                    characters: this.group.characters
                        .filter(c => c.active)
                        .map(c => ({id: c.id, name: c.name})),
                }
            }
        );

        dialogRef.afterClosed().subscribe((result) => {
            if (!result) {
                return;
            }
            const currentPoints = (kind === 'mankdebol' ? this.group.data.mankdebol : this.group.data.debilibeuk) ?? 0;
            this.group.data.changeValue(kind, Math.max(0, currentPoints - entropyPointsNeeded));
            this.groupHistory?.loadHistory();
            this.notification.success('Groupe', kind === 'mankdebol' ? 'Calamité enregistrée' : 'Bienfait enregistré');
        });
    }

    openGroupConfigDialog(): void {
        const dialogRef = this.dialog.open<GroupConfigDialogComponent,
            GroupConfigDialogData,
            GroupConfigDialogResult>(GroupConfigDialogComponent, {
            data: {
                groupConfig: this.group.config
            }
        });

        dialogRef.afterClosed().subscribe((result) => {
            if (!result) {
                return;
            }
            this.groupService.updateGroupConfig(this.group.id, result.groupConfig).subscribe(() => {
                this.group.config = GroupConfig.fromResponse(result.groupConfig);
            });
        })
    }
}
