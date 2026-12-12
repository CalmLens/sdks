# frozen_string_literal: true

# Stands in for the parts of Discourse that DiscourseCalmLens::Forum's new-post check uses, so
# the tests run its decisions without Discourse: settings, topics, uploads, jobs and the logger.
require "logger"

class Object
  def blank? = respond_to?(:empty?) ? empty? : !self
  def present? = !blank? # rubocop:disable Rails/Present
  def presence = present? ? self : nil
end

class NilClass
  def blank? = true
end

module SiteSetting
  DEFAULTS = {
    calmlens_enabled: true,
    calmlens_api_key: "clsk_test",
    calmlens_project_id: "project-1",
    calmlens_site_id: "",
    calmlens_webhook_secret: "",
    calmlens_check_images: true,
    calmlens_hold_undecided: false,
    calmlens_check_staff: false,
    calmlens_check_private_messages: false,
    calmlens_api_url: "https://api.calmlens.invalid/v1",
  }.freeze

  def self.reset! = @values = DEFAULTS.dup
  def self.method_missing(name, *args) =
    name.end_with?("=") ? @values[name.to_s.chomp("=").to_sym] = args.first : @values.fetch(name)
  def self.respond_to_missing?(*) = true
end

module Archetype
  def self.private_message = "private_message"
end

module Rails
  def self.logger = @logger ||= Logger.new(nil)
end

module Jobs
  def self.enqueued = @enqueued ||= []
  def self.enqueue(name, args) = enqueued << [name, args]
end

class Topic
  def self.topics = @topics ||= {}
  def self.find_by(id:) = topics[id]
end

class Upload
  def self.extract_upload_ids(_raw) = []
  def self.where(id:) = []
end

class Post
  def self.where(**) = Query.new

  # An empty query: no earlier posts.
  class Query
    def order(*) = []
  end
end

class FakeManager
  User = Struct.new(:id, :staff?)
  Topic = Struct.new(:id, :private_message?)
  Result = Struct.new(:action)

  attr_reader :user, :args, :enqueued

  def initialize(user, args)
    @user = user
    @args = args
  end

  def enqueue(reason)
    @enqueued = reason
    Result.new(:enqueued)
  end
end
