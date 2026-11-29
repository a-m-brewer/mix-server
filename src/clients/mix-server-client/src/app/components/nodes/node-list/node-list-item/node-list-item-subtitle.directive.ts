import {Directive} from '@angular/core';

@Directive({
  selector: '[appNodeListItemSubtitle]',
  host: {
    class: 'node-list-item-content-text-subtitle'
  }
})
export class NodeListItemSubtitleDirective {}
