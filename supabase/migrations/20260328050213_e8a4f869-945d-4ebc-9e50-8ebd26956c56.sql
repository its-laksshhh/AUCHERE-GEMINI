-- Allow room admin to update teams (for budget control)
CREATE POLICY "Room admin can update teams"
ON public.teams
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM rooms
    WHERE rooms.id = teams.room_id
    AND rooms.admin_id = auth.uid()
  )
);

-- Allow admin to delete bids (for re-auction)
CREATE POLICY "Room admin can delete bids"
ON public.bids
FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM rooms
    WHERE rooms.id = bids.room_id
    AND rooms.admin_id = auth.uid()
  )
);