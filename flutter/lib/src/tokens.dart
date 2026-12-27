import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'models.dart';

/// Returns a client token (`clct_…`) from your server, or null for someone who's signed out.
typedef GetToken = Future<String?> Function();

/// Asks an endpoint on your server for a client token.
Future<String?> fetchToken(String url, Json body) async {
  final response = await http.post(
    Uri.parse(url),
    headers: {'content-type': 'application/json'},
    body: jsonEncode(body),
  );
  if (response.statusCode < 200 || response.statusCode > 299) {
    throw StateError('Your token endpoint answered ${response.statusCode} without a token');
  }
  Object? answer;
  try {
    answer = jsonDecode(response.body);
  } on FormatException {
    return null;
  }
  return switch (answer) {
    {'token': final String token} when token.isNotEmpty => token,
    _ => null,
  };
}

/// Where a widget's client tokens come from.
@immutable
class TokenSource {
  /// Creates a source from what the app gave a widget.
  const TokenSource({
    required this.token,
    required this.getToken,
    required this.tokenUrl,
    required this.body,
  });

  /// A token that doesn't change.
  final String? token;

  /// The app's own way to fetch one.
  final GetToken? getToken;

  /// An endpoint on the app's server that answers with one.
  final String? tokenUrl;

  /// What [tokenUrl] is sent.
  final Json body;

  /// Fetches a token, or null when it's fixed or the widget needs none.
  GetToken? get fetch {
    if (token != null) return null;
    if (getToken != null) return getToken;
    final url = tokenUrl;
    return url == null ? null : () => fetchToken(url, compact(body));
  }

  /// Answers a view that asks for a token.
  Future<String?> Function(Json)? get callback {
    final fetch = this.fetch;
    return fetch == null ? null : (_) => fetch();
  }
}
