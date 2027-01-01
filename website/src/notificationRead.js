export function unreadCount(rows) {
  return rows.filter(row=>row.is_read===false).length;
}
// Mark only notifications actually fetched for this account; leave failed
// entries unread and never remove inbox history.
export async function readVisibleNotifications(rows, execute) {
  return Promise.all(rows.map(async row=>{
    if(row.is_read!==false||!row.$id)return row;
    try {
      const result=await execute("notifications.markRead",{id:row.$id},true);
      if(result?.notification?.$id===row.$id&&result.notification.is_read===true)return {...row,is_read:true};
    }catch{ /* Retry the unread entry on the next visit. */ }
    return row;
  }));
}
