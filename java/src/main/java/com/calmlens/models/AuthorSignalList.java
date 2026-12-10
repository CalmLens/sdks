package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;

/** The bot and spam signals CalmLens recorded on an author, newest first. */
public final class AuthorSignalList extends CalmLensObject {
  @Required private List<AuthorSignal> items;

  private AuthorSignalList() {}

  /** @return the signals, newest first */
  public List<AuthorSignal> getItems() { return required(items, "items"); }
}
