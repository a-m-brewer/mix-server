import {Directive} from '@angular/core';

@Directive({
  selector: '[appNodeListItemTitle]',
  host: {
    class: 'node-list-item-content-text-title'
  }
})
export class NodeListItemTitleDirective {}
