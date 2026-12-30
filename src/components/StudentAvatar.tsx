import { useEffect, useState } from 'react';

export interface AvatarStudent {
  name?: string;
  avatar: string;
  avatarImage?: string | null;
  color?: string;
}

/**
 * 放在现有头像圆框里使用：有本地照片就显示照片，图片加载失败自动回退到 emoji。
 */
export function AvatarFace({ student, alt }: { student: AvatarStudent; alt?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [student.avatarImage]);

  if (student.avatarImage && !failed) {
    return (
      <img
        className="avatar-face-img"
        src={student.avatarImage}
        alt={alt ?? `${student.name ?? '小朋友'}的头像`}
        draggable={false}
        onError={() => setFailed(true)}
      />
    );
  }
  return <span className="avatar-face-emoji" aria-hidden={alt ? undefined : true}>{student.avatar}</span>;
}

export function StudentAvatar({
  student,
  className = '',
  alt,
}: {
  student: AvatarStudent;
  className?: string;
  alt?: string;
}) {
  return (
    <span className={`student-avatar ${className}`} style={{ background: student.color ?? '#ffd98a' }}>
      <AvatarFace student={student} alt={alt} />
    </span>
  );
}

