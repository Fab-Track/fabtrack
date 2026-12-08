import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

/**
 * Edits an existing to-do from the dashboard list.
 * General tasks (Task records) edit title/description/assignee/priority/due date.
 * Job to-dos edit the note text/assignee/due date on the job's notes log.
 */
export default function TaskEditDialog({ todo, job, onClose }) {
  const qc = useQueryClient();
  const isTask = todo._type === "task";

  const [title, setTitle] = useState(isTask ? todo.title || "" : todo.text || "");
  const [description, setDescription] = useState(todo.description || "");
  const [assigneeId, setAssigneeId] = useState(todo.assignee_id || "");
  const [priority, setPriority] = useState(todo.priority || "Medium");
  const [dueDate, setDueDate] = useState(todo.due_date || "");

  const { data: employees = [] } = useQuery({
    queryKey: ["employees"],
    queryFn: () => base44.entities.Employee.list("-created_date", 200),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const assignee = employees.find((e) => e.id === assigneeId);
      const assigneeName = assignee?.name || null;

      if (isTask) {
        return base44.entities.Task.update(todo.id, {
          title: title.trim(),
          description: description.trim() || null,
          assignee_id: assigneeId || null,
          assignee_name: assigneeName,
          priority,
          due_date: dueDate || null,
        });
      }

      const updatedNotes = (job?.notes || []).map((n) =>
        n.id === todo.id
          ? {
              ...n,
              text: title.trim(),
              assignee_id: assigneeId || "",
              assignee_name: assigneeName || "",
              due_date: dueDate || "",
            }
          : n
      );
      return base44.entities.Job.update(job.id, { notes: updatedNotes });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["dashboardTasks"] });
      qc.invalidateQueries({ queryKey: ["dashboardTodoJobs"] });
      qc.invalidateQueries({ queryKey: ["job"] });
      toast.success("Task updated.");
      onClose();
    },
    onError: (e) => {
      toast.error(e?.message || "Failed to update task.");
    },
  });

  const handleSubmit = () => {
    if (!title.trim()) {
      toast.error("Task title is required.");
      return;
    }
    saveMutation.mutate();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Task</DialogTitle>
          <DialogDescription>
            {isTask ? "Update this task's details." : `Update this to-do on ${job?.job_number || "the job"}.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label className="text-xs">Task Title *</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
          </div>

          {isTask && (
            <div>
              <Label className="text-xs">Description (optional)</Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Additional details..."
                rows={2}
              />
            </div>
          )}

          <div className={isTask ? "grid grid-cols-2 gap-3" : ""}>
            <div>
              <Label className="text-xs">Assign To</Label>
              <Select value={assigneeId} onValueChange={setAssigneeId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select person..." />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name} {e.role ? `(${e.role})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {isTask && (
              <div>
                <Label className="text-xs">Priority</Label>
                <Select value={priority} onValueChange={setPriority}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="High">High</SelectItem>
                    <SelectItem value="Medium">Medium</SelectItem>
                    <SelectItem value="Low">Low</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div>
            <Label className="text-xs">Due Date (optional)</Label>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={!title.trim() || saveMutation.isPending}>
            {saveMutation.isPending && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
            Save Changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}