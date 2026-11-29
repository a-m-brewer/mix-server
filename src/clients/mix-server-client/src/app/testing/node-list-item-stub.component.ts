import { Component, EventEmitter, Input, Output } from "@angular/core";

// Stands in for NodeListItemComponent in page specs that render the real
// template: accepts its inputs and projects the title.
@Component({
    selector: 'app-node-list-item',
    template: '<ng-content select="[appNodeListItemTitle]" />'
})
export class NodeListItemStubComponent {
    @Input() public key?: string;
    @Input() public nodeType?: unknown;
    @Input() public defaultIcon?: string;
    @Input() public loadingStatus?: unknown;
    @Input() public audioPlayerState?: unknown;
    @Input() public disabled?: boolean;
    @Input() public editing?: boolean;
    @Input() public selectable?: boolean;
    @Input() public last?: boolean;
    @Output() public contentClick = new EventEmitter<unknown>();
    @Output() public selectedChange = new EventEmitter<unknown>();
}
