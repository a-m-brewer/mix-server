import {Component, ElementRef, EventEmitter, Input, Output, ViewChild, ChangeDetectionStrategy} from '@angular/core';
import {MatRippleModule} from '@angular/material/core';
import {MatProgressBarModule} from '@angular/material/progress-bar';

@Component({
  selector: 'app-expansion-panel',
  imports: [MatRippleModule, MatProgressBarModule],
  templateUrl: './expansion-panel.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './expansion-panel.component.scss'
})
export class ExpansionPanelComponent {
  @Output()
  public expanded = new EventEmitter<boolean>();

  @ViewChild('expansionPanelContent')
  public expansionPanelContent?: ElementRef;

  private get expansionPanelContentElement(): HTMLElement | null {
    if (
      !this.expansionPanelContent ||
      !this.expansionPanelContent.nativeElement ||
      !(this.expansionPanelContent.nativeElement instanceof HTMLElement)
    ) {
      return null;
    }
    return this.expansionPanelContent.nativeElement;
  }

  public togglePanel(): void {
    if (!this.expansionPanelContentElement) {
      return;
    }

    if (
      !this.expansionPanelContentElement.style.maxHeight ||
      this.expansionPanelContentElement.style.maxHeight === '0' ||
      this.expansionPanelContentElement.style.maxHeight === '0px'
    ) {
      this.expansionPanelContentElement.style.maxHeight = this.expansionPanelContentElement.scrollHeight + 'px';
      this.expanded.emit(true);
    } else {
      this.expansionPanelContentElement.style.maxHeight = '0';
      this.expanded.emit(false);
    }
  }
}
